# Business MCP Tool Design Rules

## 1. Coarse-Grained Business Semantics (Anti-CRUD Sprawl)

- **Bad**: Exposing 80 raw endpoints (`get_user_by_id`, `get_user_roles`, `get_user_dept`, `post_order_header`, `post_order_line_1`, ...).
- **Good**: Exposing 10–25 intent-aligned tools per business domain (`order_search`, `order_get_detail`, `order_create_draft`, `order_submit_approval`).
- Prefer **read aggregation inside the Adapter** over forcing the LLM to chain 5 sequential read calls.

## 2. Naming & Descriptions

- Format: `^[a-z][a-z0-9_]{2,47}$` (`<domain>_<verb>_<object>`).
- Keep descriptions concise (<= 240 chars) and factual: state inputs, preconditions, side effects, and whether user confirmation is required.
- Avoid marketing adjectives or vague verbs like `handle_order` or `process_data`.

## 3. Input Schema Safety

- Always set `additionalProperties: false` on root input objects.
- Always declare `enum` for finite status/type values and `minimum`/`maximum`/`maxLength` bounds.
- **Identity Injection Rule**: Never take `currentUserId`, `operatorId`, `tenantId`, or `permissions` from model inputs. The Adapter must populate them exclusively from the verified OBO auth context.
- **Pagination Rule**: Every list/search tool must bound `pageSize <= 50` (default `<= 20`) and return `{ items, total, hasMore, nextPage }` so the model knows when results are truncated.

## 4. Output Truncation & PII Redaction

- Hard cap serialized JSON output at `<= 16 KB`–`32 KB` (`outputBudget.maxBytes`). If truncated, include `truncated: true` and a hint telling the model how to narrow filters.
- Strip internal DB columns (`deletedFlag`, `passwordHash`, `rawStackTrace`, internal join IDs) and mask PII (`138****1234`, `a***@example.com`) inside the Adapter before returning to the LLM.

## 5. Structured, Self-Recoverable Errors

Never leak raw SQL/stack traces to the model. Every tool error must return a structured envelope:

```json
{
  "ok": false,
  "error": {
    "code": "CONFIRMATION_REQUIRED | PERMISSION_DENIED | VALIDATION_ERROR | NOT_FOUND | CONFLICT | RATE_LIMITED | UPSTREAM_ERROR",
    "message": "Human- and LLM-readable summary of what failed",
    "retryable": false,
    "suggestedAction": "Concrete next step for the model or user (e.g., ask user to confirm the summary card)",
    "confirmationRequest": {
      "confirmationToken": "cft_...",
      "expiresAt": "2026-12-23T12:05:00Z",
      "title": "Confirm order approval",
      "summary": { "orderNo": "SO-2026-001", "amount": "12,800 CNY" }
    }
  }
}
```

## 6. Two-Phase HITL Execution Protocol (`L2` / `L3`)

### 6.1 Immutable Confirmation (`confirm_card` / `dual_approval`)
1. Model calls `L2`/`L3` tool **without** `confirmationToken`.
2. Adapter validates auth, RBAC, and input schema, checks business preconditions, and **does NOT mutate state**. Instead it issues a single-use short-TTL `confirmationToken` bound to `(userId, toolName, canonicalArgsHash)` and returns `code: "CONFIRMATION_REQUIRED"` with a projected & PII-redacted `confirmationRequest.summary`.
3. Workbench UI renders a native confirmation card showing the exact summary.
4. When the human clicks **Confirm**, the workbench sends the confirmation approval (passing `confirmationToken` back to the tool/adapter). For `L3` (`dual_approval`), a second independent authenticated reviewer (`approverId != requesterId`) must approve the server-side request before execution.
5. Adapter verifies `(token unused, not expired, userId matches, toolName matches, argsHash matches, and approverId != requesterId for L3)`, marks token consumed, invokes the legacy API with `idempotencyKey`, writes an audit log entry, and returns the result.

### 6.2 Editable Draft & Diff Confirmation (`editable_draft_card` / `diff_confirm_card`)
When users frequently fine-tune generated fields (e.g., creating drafts, editing multi-field settings, revising copy/rules) before committing:
1. Declare `hitl.mode: "editable_draft_card"` (or `"diff_confirm_card"`) plus an explicit `hitl.editableFields` allowlist (sensitive identity/control fields like `tenantId`, `userId`, `role`, `permissions`, `confirmationToken` are forbidden in `editableFields`).
2. On phase 1, the Adapter locks all non-editable fields via `lockedArgsHash` and issues a single-use `confirmationToken` bound to `(userId, toolName, lockedArgsHash, editableFields)`.
3. On phase 2, the frontend submits user-edited fields **directly to a controlled confirmation/commit endpoint**—never routing edited values back through the LLM where prompt injection or hallucination could alter them.
4. The server validates the token, verifies `lockedArgsHash` is unchanged, ensures only fields within `editableFields` changed, re-runs full JSON Schema and business permission validation, consumes the single-use token, and logs both `originalArgsHash` and `finalArgsHash` in the audit trail.
5. `L3` high-risk operations MUST still require `dual_approval` and cannot downgrade to `editable_draft_card`.

## 7. OpenAI-Compatible & Private Model Gateway Fallback Rules

When integrating with private deployments (`vLLM`, `Ollama`, `LiteLLM`, `OneAPI`) or third-party OpenAI-compatible gateways:
1. **Tool Schema Compatibility**: If a gateway rejects vendor-specific JSON Schema extensions (such as `strict: true` or unsupported draft keywords), strip those outer transport hints at the LLM gateway adapter edge while keeping full schema validation enforced inside `LegacyApiAdapter`.
2. **Capability Fallback on HTTP 400**: If a request fails with HTTP `400` because the selected model/gateway rejects `reasoning_effort`/`thinking` or `web_search` parameters, retry **once** without the unsupported capability parameter and surface a calm non-technical notice to the user (e.g., "Switched to standard response mode because this model does not support deep thinking").
3. **Zero Security Downgrade**: Fallback retries MUST NEVER disable or relax OBO authentication, RBAC checks, PII redaction, `outputBudget`, or `L2`/`L3` HITL confirmation rules.
