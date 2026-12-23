using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace Example.Ai.Adapter;

/// <summary>
/// Reference non-invasive intermediate Adapter for ASP.NET Core (.NET 8+) MCP tools.
/// Enforces OBO auth, RBAC, recursive canonical SHA-256 argsHash, summaryFields + PII redaction,
/// L2 single-use confirmation tokens, L3 independent dual approval (approverId != requesterId),
/// sanitized upstream errors, and structured audit logging.
/// </summary>
public enum RiskTier { L0, L1, L2, L3 }

public sealed record CallerContext(
    string UserId,
    string TenantId,
    string? DepartmentId,
    IReadOnlySet<string> Permissions,
    string OboToken,
    string TraceId,
    string? ConversationId = null
);

public sealed record ConfirmationRequest(
    string ConfirmationToken,
    DateTimeOffset ExpiresAt,
    string Title,
    IDictionary<string, object?> Summary,
    bool DualApprovalRequired = false,
    IReadOnlySet<string>? EditableFields = null
);

public sealed record ToolError(
    string Code,
    string Message,
    bool Retryable,
    string? SuggestedAction = null,
    ConfirmationRequest? ConfirmationRequest = null
);

public sealed record ToolResult(bool Ok, object? Data = null, bool Truncated = false, ToolError? Error = null)
{
    public static ToolResult Success(object? data, bool truncated = false) => new(true, data, truncated, null);
    public static ToolResult Failure(ToolError error) => new(false, null, false, error);
}

public interface IConfirmationTokenStore
{
    Task<(string Token, DateTimeOffset ExpiresAt)> IssueAsync(
        string requesterId,
        string toolName,
        string argsHash,
        TimeSpan ttl,
        bool dualApprovalRequired,
        CancellationToken ct = default);

    /// <summary>Atomic L2 single-user verify and consume.</summary>
    Task<bool> ConsumeAsync(
        string token,
        string requesterId,
        string toolName,
        string argsHash,
        CancellationToken ct = default);

    /// <summary>
    /// Atomic L3 dual-approval verify and consume.
    /// Store MUST verify an independent server-side approval record where
    /// approvedBy != requesterId (never trust LLM-supplied approverId).
    /// </summary>
    Task<bool> ConsumeDualApprovalAsync(
        string token,
        string requesterId,
        string toolName,
        string argsHash,
        CancellationToken ct = default);
}

public interface IAuditLogger
{
    Task RecordAsync(IDictionary<string, object?> entry, CancellationToken ct = default);
}

public sealed record ToolSpec(
    string ToolName,
    RiskTier RiskTier,
    IReadOnlyList<string> RequiredPermissions,
    string ConfirmationTitle,
    IReadOnlyList<string> SummaryFields,
    IReadOnlySet<string> EditableFields,
    IReadOnlySet<string> PiiFields,
    Func<IDictionary<string, object?>, CallerContext, CancellationToken, Task<object?>> ExecuteLegacy
);

public sealed class LegacyApiAdapter
{
    private static readonly HashSet<string> ControlKeys = new(StringComparer.Ordinal)
    {
        "confirmationToken",
        "approvalRequestId"
    };

    private readonly IConfirmationTokenStore _confirmationStore;
    private readonly IAuditLogger _auditLogger;

    public LegacyApiAdapter(IConfirmationTokenStore confirmationStore, IAuditLogger auditLogger)
    {
        _confirmationStore = confirmationStore;
        _auditLogger = auditLogger;
    }

    public async Task<ToolResult> InvokeAsync(
        ToolSpec spec,
        IDictionary<string, object?>? rawArgs,
        CallerContext? caller,
        CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var isMutation = spec.RiskTier is RiskTier.L2 or RiskTier.L3;
        var argsHash = "unhashable";
        string? lockedArgsHash = null;
        string? confirmationTokenId = null;
        string? idempotencyKey = null;
        var status = "error";

        try
        {
            var safeRawArgs = rawArgs ?? new Dictionary<string, object?>();
            var businessArgs = StripControlArgs(safeRawArgs);
            argsHash = CanonicalArgsHash(businessArgs);
            IReadOnlySet<string> editableSet = spec.RiskTier == RiskTier.L2 && spec.EditableFields.Count > 0
                ? spec.EditableFields
                : new HashSet<string>();
            lockedArgsHash = editableSet.Count > 0
                ? CanonicalArgsHash(ExcludeKeys(businessArgs, editableSet))
                : argsHash;

            if (caller is null || string.IsNullOrWhiteSpace(caller.UserId) || string.IsNullOrWhiteSpace(caller.OboToken))
            {
                status = "denied";
                return ToolResult.Failure(new ToolError(
                    "PERMISSION_DENIED", "Authenticated OBO user context is required.", false));
            }

            // Stage 2: RBAC (+ TODO(guard): wire row-level anti-IDOR tenant/dept ownership check per entity)
            foreach (var perm in spec.RequiredPermissions)
            {
                if (!caller.Permissions.Contains(perm))
                {
                    status = "denied";
                    return ToolResult.Failure(new ToolError(
                        "PERMISSION_DENIED", $"Missing required permission: {perm}", false));
                }
            }

            // TODO(guard): Stage 3 — validate businessArgs against JSON Schema (pageSize <= 50, enums, max lengths).

            if (isMutation)
            {
                safeRawArgs.TryGetValue("idempotencyKey", out var rawIdkObj);
                idempotencyKey = rawIdkObj is string sIdk && !string.IsNullOrWhiteSpace(sIdk)
                    ? sIdk.Trim()
                    : "idk_" + Sha256Hex($"{caller.UserId}:{spec.ToolName}:{argsHash}")[..24];
                businessArgs["idempotencyKey"] = idempotencyKey;

                var dualRequired = spec.RiskTier == RiskTier.L3;
                safeRawArgs.TryGetValue("confirmationToken", out var tokenObj);
                var token = tokenObj as string;

                if (string.IsNullOrWhiteSpace(token))
                {
                    var (issuedToken, expiresAt) = await _confirmationStore.IssueAsync(
                        caller.UserId, spec.ToolName, lockedArgsHash, TimeSpan.FromMinutes(5), dualRequired, ct);
                    confirmationTokenId = issuedToken.Length > 12 ? issuedToken[..12] : issuedToken;
                    var summary = BuildSafeSummary(businessArgs, spec.SummaryFields, spec.PiiFields);
                    status = "confirmation_required";
                    var msg = dualRequired
                        ? "Dual approval by a different authorized reviewer is required before executing this high-risk action."
                        : "Explicit user confirmation is required before modifying business state.";
                    var hint = dualRequired
                        ? "Route this confirmationToken to an independent approver (approverId != requesterId) before retrying."
                        : "Render the confirmation card and retry with confirmationToken after approval.";

                    return ToolResult.Failure(new ToolError(
                        "CONFIRMATION_REQUIRED",
                        msg,
                        false,
                        hint,
                        new ConfirmationRequest(
                            issuedToken,
                            expiresAt,
                            spec.ConfirmationTitle,
                            summary,
                            dualRequired,
                            editableSet.Count > 0 ? editableSet : null)));
                }

                confirmationTokenId = token.Length > 12 ? token[..12] : token;
                var consumed = dualRequired
                    ? await _confirmationStore.ConsumeDualApprovalAsync(token, caller.UserId, spec.ToolName, lockedArgsHash, ct)
                    : await _confirmationStore.ConsumeAsync(token, caller.UserId, spec.ToolName, lockedArgsHash, ct);

                if (!consumed)
                {
                    status = "denied";
                    var msg = dualRequired
                        ? "Dual-approval token is invalid, expired, self-approved, or mismatched."
                        : "Confirmation token is invalid, expired, or does not match arguments.";
                    return ToolResult.Failure(new ToolError("PERMISSION_DENIED", msg, false));
                }
            }

            var data = await spec.ExecuteLegacy(businessArgs, caller, ct);
            var safeData = RedactPii(data, spec.PiiFields);
            // TODO(guard): Stage 7 — enforce maxItems (<= 50) & maxBytes (<= 32768) output budget before returning.
            status = "ok";
            return ToolResult.Success(safeData, false);
        }
        catch (Exception)
        {
            status = "error";
            // Log full exception server-side with caller.TraceId; never leak raw SQL/stack traces to the LLM.
            // Never auto-retry L2/L3 mutations on timeout/error to prevent duplicate orders or double charges.
            var suggestedAction = isMutation
                ? $"Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey={idempotencyKey} first."
                : null;
            return ToolResult.Failure(new ToolError(
                "UPSTREAM_ERROR",
                "Upstream business service failed. Check server audit logs using traceId.",
                !isMutation,
                suggestedAction));
        }
        finally
        {
            if (caller is not null && !string.IsNullOrWhiteSpace(caller.UserId))
            {
                await _auditLogger.RecordAsync(new Dictionary<string, object?>
                {
                    ["traceId"] = caller.TraceId,
                    ["conversationId"] = caller.ConversationId,
                    ["userId"] = caller.UserId,
                    ["tenantId"] = caller.TenantId,
                    ["toolName"] = spec.ToolName,
                    ["riskTier"] = spec.RiskTier.ToString(),
                    ["status"] = status,
                    ["latencyMs"] = sw.ElapsedMilliseconds,
                    ["argsHash"] = argsHash,
                    ["lockedArgsHash"] = lockedArgsHash,
                    ["confirmationTokenId"] = confirmationTokenId,
                    ["idempotencyKey"] = idempotencyKey
                }, ct);
            }
        }
    }

    private static IDictionary<string, object?> ExcludeKeys(
        IDictionary<string, object?> source,
        IReadOnlySet<string> excluded)
    {
        var copy = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var kv in source)
        {
            if (!excluded.Contains(kv.Key)) copy[kv.Key] = kv.Value;
        }
        return copy;
    }

    private static IDictionary<string, object?> StripControlArgs(IDictionary<string, object?> rawArgs)
    {
        var copy = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var kv in rawArgs)
        {
            if (kv.Key is null || ControlKeys.Contains(kv.Key)) continue;
            copy[kv.Key] = kv.Value;
        }
        return copy;
    }

    /// <summary>Fail-closed summary projection: never echoes raw businessArgs when summaryFields is empty.</summary>
    private static IDictionary<string, object?> BuildSafeSummary(
        IDictionary<string, object?> businessArgs,
        IReadOnlyList<string> summaryFields,
        IReadOnlySet<string> piiFields)
    {
        var projected = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var field in summaryFields)
        {
            if (businessArgs.TryGetValue(field, out var val))
            {
                projected[field] = val;
            }
        }
        return (IDictionary<string, object?>)RedactPii(projected, piiFields)!;
    }

    private static object? RedactPii(object? value, IReadOnlySet<string> piiFields)
    {
        if (value is null || piiFields.Count == 0) return value;

        if (value is IDictionary dict)
        {
            var copy = new Dictionary<string, object?>(dict.Count, StringComparer.Ordinal);
            foreach (DictionaryEntry entry in dict)
            {
                if (entry.Key is null) continue;
                var key = entry.Key.ToString()!;
                if (piiFields.Contains(key) && entry.Value is string s)
                {
                    copy[key] = MaskPii(s);
                }
                else
                {
                    copy[key] = RedactPii(entry.Value, piiFields);
                }
            }
            return copy;
        }

        if (value is IEnumerable enumerable and not string)
        {
            var copy = new List<object?>();
            foreach (var item in enumerable)
            {
                copy.Add(RedactPii(item, piiFields));
            }
            return copy;
        }

        return value;
    }

    private static string MaskPii(string raw) =>
        raw.Length <= 4 ? "****" : $"{raw[..2]}****{raw[^2..]}";

    private static readonly JsonSerializerOptions CanonicalJsonOptions = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private static string Sha256Hex(string input)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    /// <summary>
    /// Recursive deterministic canonical JSON + SHA-256 hashing across IDictionary, IEnumerable, and System.Text.Json.JsonElement.
    /// Uses UnsafeRelaxedJsonEscaping so UTF-8 and &lt;&gt;&amp; match TS/Java/Python/Go/PHP hashes byte-for-byte.
    /// </summary>
    public static string CanonicalArgsHash(IDictionary<string, object?> businessArgs)
    {
        var normalized = NormalizeForJson(businessArgs);
        var json = JsonSerializer.Serialize(normalized, CanonicalJsonOptions);
        return Sha256Hex(json);
    }

    private static object? NormalizeForJson(object? value)
    {
        if (value is null) return null;
        if (value is JsonElement el)
        {
            return el.ValueKind switch
            {
                JsonValueKind.Object => NormalizeJsonObject(el),
                JsonValueKind.Array => el.EnumerateArray().Select(item => NormalizeForJson(item)).ToList(),
                JsonValueKind.String => el.GetString(),
                JsonValueKind.Number => el.TryGetInt64(out var l) ? l : el.GetDouble(),
                JsonValueKind.True => true,
                JsonValueKind.False => false,
                _ => null
            };
        }
        if (value is IDictionary dict)
        {
            var sorted = new SortedDictionary<string, object?>(StringComparer.Ordinal);
            foreach (DictionaryEntry entry in dict)
            {
                if (entry.Key is null) continue;
                sorted[entry.Key.ToString()!] = NormalizeForJson(entry.Value);
            }
            return sorted;
        }
        if (value is IEnumerable enumerable and not string)
        {
            var list = new List<object?>();
            foreach (var item in enumerable)
            {
                list.Add(NormalizeForJson(item));
            }
            return list;
        }
        return value;
    }

    private static SortedDictionary<string, object?> NormalizeJsonObject(JsonElement obj)
    {
        var sorted = new SortedDictionary<string, object?>(StringComparer.Ordinal);
        foreach (var prop in obj.EnumerateObject())
        {
            sorted[prop.Name] = NormalizeForJson(prop.Value);
        }
        return sorted;
    }
}
