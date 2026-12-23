package com.example.ai.adapter;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.BiFunction;

/**
 * Reference non-invasive intermediate Adapter base for Spring Boot / Spring AI MCP tools.
 * Adapt package name, JSON serializer (Jackson), ConfirmationTokenStore (Redis), and AuditLogger to your project.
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
      Map<String, Object> summary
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
    ConfirmationRequest issue(String userId, String toolName, String argsHash, Duration ttl, String title, Map<String, Object> summary);
    boolean consume(String token, String userId, String toolName, String argsHash);
  }

  public interface AuditLogger {
    void record(String traceId, String conversationId, String userId, String tenantId,
                String toolName, RiskTier riskTier, String status, long latencyMs, String argsHash);
  }

  public record ToolSpec<T>(
      String toolName,
      RiskTier riskTier,
      List<String> requiredPermissions,
      String confirmationTitle,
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
    String argsHash = canonicalArgsHash(rawArgs);
    String status = "error";

    try {
      if (caller == null || caller.userId() == null || caller.oboToken() == null || caller.oboToken().isBlank()) {
        status = "denied";
        return ToolResult.failure(new ToolError(
            "PERMISSION_DENIED", "Authenticated OBO user context is required.", false, null, null));
      }

      for (String perm : spec.requiredPermissions()) {
        if (!caller.permissions().contains(perm)) {
          status = "denied";
          return ToolResult.failure(new ToolError(
              "PERMISSION_DENIED", "Missing required permission: " + perm, false, null, null));
        }
      }

      if (spec.riskTier() == RiskTier.L2 || spec.riskTier() == RiskTier.L3) {
        Object tokenObj = rawArgs.get("confirmationToken");
        String token = tokenObj instanceof String s && !s.isBlank() ? s : null;
        if (token == null) {
          Map<String, Object> summary = new TreeMap<>(rawArgs);
          summary.remove("confirmationToken");
          ConfirmationRequest req = confirmationStore.issue(
              caller.userId(), spec.toolName(), argsHash, Duration.ofMinutes(5), spec.confirmationTitle(), summary);
          status = "confirmation_required";
          return ToolResult.failure(new ToolError(
              "CONFIRMATION_REQUIRED",
              "User confirmation is required before modifying business state.",
              false,
              "Show the confirmation card and re-invoke with confirmationToken after approval.",
              req));
        }
        if (!confirmationStore.consume(token, caller.userId(), spec.toolName(), argsHash)) {
          status = "denied";
          return ToolResult.failure(new ToolError(
              "PERMISSION_DENIED",
              "Invalid, expired, or mismatched confirmationToken.",
              false,
              "Ask the user to confirm again.",
              null));
        }
      }

      Map<String, Object> businessArgs = new TreeMap<>(rawArgs);
      businessArgs.remove("confirmationToken");
      T result = spec.legacyInvoker().apply(businessArgs, caller);
      status = "ok";
      return ToolResult.success(result, false);
    } catch (Exception ex) {
      status = "error";
      // Log full exception server-side with caller.traceId(); never leak raw SQL/stack traces to the LLM.
      return ToolResult.failure(new ToolError(
          "UPSTREAM_ERROR", "Upstream business service failed. Check audit logs with traceId.", true, null, null));
    } finally {
      if (caller != null && caller.userId() != null) {
        auditLogger.record(
            caller.traceId(), caller.conversationId(), caller.userId(), caller.tenantId(),
            spec.toolName(), spec.riskTier(), status, System.currentTimeMillis() - start, argsHash);
      }
    }
  }

  private static String canonicalArgsHash(Map<String, Object> rawArgs) {
    try {
      // Production note: serialize using Jackson with MapperFeature.SORT_PROPERTIES_ALPHABETICALLY
      // and SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS for deterministic nested-map hashing.
      Map<String, Object> sorted = new TreeMap<>(rawArgs);
      sorted.remove("confirmationToken");
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] hash = digest.digest(sorted.toString().getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(hash);
    } catch (Exception ex) {
      throw new IllegalStateException("Failed to hash tool arguments", ex);
    }
  }
}
