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

1. Model calls `L2` tool **without** `confirmationToken`.
2. Adapter validates auth, RBAC, and input schema, checks business preconditions, and **does NOT mutate state**. Instead it issues a single-use short-TTL `confirmationToken` bound to `(userId, toolName, canonicalArgsHash)` and returns `code: "CONFIRMATION_REQUIRED"` with `confirmationRequest`.
3. Workbench UI renders a native confirmation card showing the exact summary.
4. When the human clicks **Confirm**, the workbench sends the confirmation approval (passing `confirmationToken` back to the tool/adapter).
5. Adapter verifies `(token unused, not expired, userId matches, toolName matches, argsHash matches)`, marks token consumed, invokes the legacy API with `idempotencyKey`, writes an audit log entry, and returns the result.
