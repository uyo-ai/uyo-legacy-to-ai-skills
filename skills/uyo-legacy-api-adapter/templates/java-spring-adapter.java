package com.example.ai.adapter;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.BiFunction;

/**
 * Reference non-invasive intermediate Adapter base for Spring Boot / Spring AI MCP tools.
 * Adapt package name, JSON serializer (Jackson), ConfirmationTokenStore (Redis), DualApprovalStore, and AuditLogger.
 */
public class LegacyApiAdapter {

  public enum RiskTier { L0, L1, L2, L3 }

  public record CallerContext(
      String userId,
      String tenantId,
      String departmentId,
      Set<String> permissions,
      String oboToken,
      String traceId,
      String conversationId
  ) {}

  public record ConfirmationRequest(
      String confirmationToken,
      Instant expiresAt,
      String title,
      Map<String, Object> summary,
      boolean dualApprovalRequired,
      Set<String> editableFields
  ) {}

  public record ToolError(
      String code,
      String message,
      boolean retryable,
      String suggestedAction,
      ConfirmationRequest confirmationRequest
  ) {}

  public record ToolResult<T>(boolean ok, T data, boolean truncated, ToolError error) {
    public static <T> ToolResult<T> success(T data, boolean truncated) {
      return new ToolResult<>(true, data, truncated, null);
    }
    public static <T> ToolResult<T> failure(ToolError error) {
      return new ToolResult<>(false, null, false, error);
    }
  }

  public interface ConfirmationTokenStore {
    ConfirmationRequest issue(
        String requesterId,
        String toolName,
        String argsHash,
        Duration ttl,
        String title,
        Map<String, Object> summary,
        boolean dualApprovalRequired
    );

    /** Single-person L2 atomic verify & consume. */
    boolean consume(String token, String requesterId, String toolName, String argsHash);

    /**
     * L3 dual-approval atomic verify & consume.
     * MUST validate against a server-side approval record (never trust LLM-supplied approverId):
     * - token matches requesterId, toolName, argsHash, is unexpired and unused
     * - approvedBy is non-blank AND !approvedBy.equals(requesterId)
     * - status == APPROVED
     */
    boolean consumeDualApproval(String token, String requesterId, String toolName, String argsHash);
  }

  public interface AuditLogger {
    void record(
        String traceId,
        String conversationId,
        String userId,
        String tenantId,
        String toolName,
        RiskTier riskTier,
        String status,
        long latencyMs,
        String argsHash
    );
  }

  public record ToolSpec<T>(
      String toolName,
      RiskTier riskTier,
      List<String> requiredPermissions,
      String confirmationTitle,
      List<String> summaryFields,
      Set<String> editableFields,
      Set<String> piiFields,
      BiFunction<Map<String, Object>, CallerContext, T> legacyInvoker
  ) {}

  private final ConfirmationTokenStore confirmationStore;
  private final AuditLogger auditLogger;

  public LegacyApiAdapter(ConfirmationTokenStore confirmationStore, AuditLogger auditLogger) {
    this.confirmationStore = confirmationStore;
    this.auditLogger = auditLogger;
  }

  public <T> ToolResult<T> invoke(ToolSpec<T> spec, Map<String, Object> rawArgs, CallerContext caller) {
    long start = System.currentTimeMillis();
    Map<String, Object> safeRawArgs = rawArgs == null ? Collections.emptyMap() : rawArgs;
    Map<String, Object> businessArgs = stripControlArgs(safeRawArgs);
    String argsHash = canonicalArgsHash(businessArgs);
    Set<String> editableSet = (spec.riskTier() == RiskTier.L2 && spec.editableFields() != null)
        ? spec.editableFields()
        : Collections.emptySet();
    // For editable_draft_card / diff_confirm_card (L2 only), bind token to locked (non-editable) fields.
    // L3 ALWAYS hashes full businessArgs and never allows editable downgrade.
    String verificationHash = editableSet.isEmpty()
        ? argsHash
        : canonicalArgsHash(excludeKeys(businessArgs, editableSet));
    boolean isMutation = spec.riskTier() == RiskTier.L2 || spec.riskTier() == RiskTier.L3;
    String status = "error";

    try {
      if (caller == null || caller.userId() == null || caller.userId().isBlank()
          || caller.oboToken() == null || caller.oboToken().isBlank()) {
        status = "denied";
        return ToolResult.failure(new ToolError(
            "PERMISSION_DENIED", "Authenticated OBO user context is required.", false, null, null));
      }

      Set<String> callerPerms = caller.permissions() == null ? Collections.emptySet() : caller.permissions();
      for (String perm : spec.requiredPermissions()) {
        if (!callerPerms.contains(perm)) {
          status = "denied";
          return ToolResult.failure(new ToolError(
              "PERMISSION_DENIED", "Missing required permission: " + perm, false, null, null));
        }
      }

      if (spec.riskTier() == RiskTier.L2 || spec.riskTier() == RiskTier.L3) {
        boolean dualRequired = spec.riskTier() == RiskTier.L3;
        Object tokenObj = safeRawArgs.get("confirmationToken");
        String token = tokenObj instanceof String s && !s.isBlank() ? s : null;
        if (token == null) {
          Map<String, Object> summary = buildSafeSummary(businessArgs, spec.summaryFields(), spec.piiFields());
          ConfirmationRequest req = confirmationStore.issue(
              caller.userId(),
              spec.toolName(),
              verificationHash,
              Duration.ofMinutes(5),
              spec.confirmationTitle(),
              summary,
              dualRequired
          );
          ConfirmationRequest enrichedReq = new ConfirmationRequest(
              req.confirmationToken(), req.expiresAt(), req.title(), req.summary(), dualRequired, editableSet);
          status = "confirmation_required";
          String msg = dualRequired
              ? "Dual approval by a different authorized approver is required before executing this high-risk action."
              : "User confirmation is required before modifying business state.";
          String hint = dualRequired
              ? "Route this confirmationToken to a second authorized approver (approverId != requesterId) before retrying."
              : "Show the confirmation card and re-invoke with confirmationToken after approval.";
          return ToolResult.failure(new ToolError("CONFIRMATION_REQUIRED", msg, false, hint, enrichedReq));
        }

        boolean consumed = dualRequired
            ? confirmationStore.consumeDualApproval(token, caller.userId(), spec.toolName(), verificationHash)
            : confirmationStore.consume(token, caller.userId(), spec.toolName(), verificationHash);
        if (!consumed) {
          status = "denied";
          String msg = dualRequired
              ? "Dual-approval token is invalid, expired, unapproved by a second reviewer, or mismatched."
              : "Invalid, expired, or mismatched confirmationToken.";
          return ToolResult.failure(new ToolError(
              "PERMISSION_DENIED", msg, false, "Request a fresh confirmation or dual approval.", null));
        }
      }

      T result = spec.legacyInvoker().apply(businessArgs, caller);
      @SuppressWarnings("unchecked")
      T safeResult = (T) redactPii(result, spec.piiFields() == null ? Collections.emptySet() : spec.piiFields());
      status = "ok";
      return ToolResult.success(safeResult, false);
    } catch (Exception ex) {
      status = "error";
      // Log full exception server-side with caller.traceId(); never leak raw SQL/stack traces to the LLM.
      // Never auto-retry L2/L3 mutations on timeout/error to prevent duplicate orders or double charges.
      String suggestedAction = isMutation
          ? "Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey first."
          : "You may retry this read operation once or inspect audit logs with traceId.";
      return ToolResult.failure(new ToolError(
          "UPSTREAM_ERROR",
          "Upstream business service failed. Check audit logs with traceId.",
          !isMutation,
          suggestedAction,
          null));
    } finally {
      if (caller != null && caller.userId() != null && auditLogger != null) {
        auditLogger.record(
            caller.traceId(), caller.conversationId(), caller.userId(), caller.tenantId(),
            spec.toolName(), spec.riskTier(), status, System.currentTimeMillis() - start, argsHash);
      }
    }
  }

  private static Map<String, Object> excludeKeys(Map<String, Object> source, Set<String> keysToExclude) {
    Map<String, Object> out = new LinkedHashMap<>();
    for (Map.Entry<String, Object> entry : source.entrySet()) {
      if (!keysToExclude.contains(entry.getKey())) {
        out.put(entry.getKey(), entry.getValue());
      }
    }
    return out;
  }

  private static Map<String, Object> stripControlArgs(Map<String, Object> rawArgs) {
    Map<String, Object> out = new LinkedHashMap<>();
    for (Map.Entry<String, Object> entry : rawArgs.entrySet()) {
      String key = entry.getKey();
      if (key == null || "confirmationToken".equals(key) || "approvalRequestId".equals(key)) {
        continue;
      }
      out.put(key, entry.getValue());
    }
    return out;
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> buildSafeSummary(
      Map<String, Object> businessArgs,
      List<String> summaryFields,
      Set<String> piiFields
  ) {
    Set<String> pii = piiFields == null ? Collections.emptySet() : piiFields;
    Map<String, Object> projected = new LinkedHashMap<>();
    if (summaryFields != null && !summaryFields.isEmpty()) {
      for (String field : summaryFields) {
        if (businessArgs.containsKey(field)) {
          projected.put(field, businessArgs.get(field));
        }
      }
    } else {
      projected.putAll(businessArgs);
    }
    return (Map<String, Object>) redactPii(projected, pii);
  }

  private static Object redactPii(Object value, Set<String> piiFields) {
    if (value == null || piiFields.isEmpty()) {
      return value;
    }
    if (value instanceof Map<?, ?> map) {
      Map<String, Object> copy = new LinkedHashMap<>();
      for (Map.Entry<?, ?> entry : map.entrySet()) {
        if (entry.getKey() == null) continue;
        String key = String.valueOf(entry.getKey());
        Object v = entry.getValue();
        if (piiFields.contains(key) && v instanceof String s) {
          copy.put(key, maskPii(s));
        } else {
          copy.put(key, redactPii(v, piiFields));
        }
      }
      return copy;
    }
    if (value instanceof List<?> list) {
      List<Object> copy = new ArrayList<>(list.size());
      for (Object item : list) {
        copy.add(redactPii(item, piiFields));
      }
      return copy;
    }
    return value;
  }

  private static String maskPii(String raw) {
    if (raw.length() <= 4) return "****";
    return raw.substring(0, 2) + "****" + raw.substring(raw.length() - 2);
  }

  /**
   * Recursive deterministic canonical JSON + SHA-256 hashing.
   * Handles nested maps, lists, null values, and escapes strings safely without external dependencies.
   */
  public static String canonicalArgsHash(Map<String, Object> businessArgs) {
    try {
      String canonical = toCanonicalJson(businessArgs);
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] hash = digest.digest(canonical.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(hash);
    } catch (Exception ex) {
      throw new IllegalStateException("Failed to hash tool arguments", ex);
    }
  }

  private static String toCanonicalJson(Object value) {
    if (value == null) return "null";
    if (value instanceof Boolean || value instanceof Number) return value.toString();
    if (value instanceof String s) return quoteJsonString(s);
    if (value instanceof Map<?, ?> map) {
      List<String> keys = new ArrayList<>();
      Map<String, Object> normalized = new LinkedHashMap<>();
      for (Map.Entry<?, ?> entry : map.entrySet()) {
        if (entry.getKey() == null) continue;
        String key = String.valueOf(entry.getKey());
        keys.add(key);
        normalized.put(key, entry.getValue());
      }
      Collections.sort(keys);
      StringBuilder sb = new StringBuilder("{");
      for (int i = 0; i < keys.size(); i++) {
        if (i > 0) sb.append(',');
        String k = keys.get(i);
        sb.append(quoteJsonString(k)).append(':').append(toCanonicalJson(normalized.get(k)));
      }
      return sb.append('}').toString();
    }
    if (value instanceof Collection<?> col) {
      StringBuilder sb = new StringBuilder("[");
      int i = 0;
      for (Object item : col) {
        if (i++ > 0) sb.append(',');
        sb.append(toCanonicalJson(item));
      }
      return sb.append(']').toString();
    }
    return quoteJsonString(String.valueOf(value));
  }

  private static String quoteJsonString(String s) {
    StringBuilder sb = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      switch (c) {
        case '"' -> sb.append("\\\"");
        case '\\' -> sb.append("\\\\");
        case '\b' -> sb.append("\\b");
        case '\f' -> sb.append("\\f");
        case '\n' -> sb.append("\\n");
        case '\r' -> sb.append("\\r");
        case '\t' -> sb.append("\\t");
        default -> {
          if (c < 0x20) {
            sb.append(String.format("\\u%04x", (int) c));
          } else {
            sb.append(c);
          }
        }
      }
    }
    return sb.append('"').toString();
  }
}
