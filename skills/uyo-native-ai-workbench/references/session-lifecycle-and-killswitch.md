# Conversation Lifecycle, Context Compaction & Kill-Switch Degradation Spec

Production AI workbenches must remain safe, fast, and compliant across long multi-turn sessions and during LLM provider outages. Follow these four operational guardrails alongside `workbench-ux-spec.md` and `provider-settings-spec.md`.

---

## 1. Redacted Conversation Persistence (脱敏落库)

1. **Never persist raw unredacted tool payloads** into chat history tables, Redis caches, or frontend `localStorage`/`IndexedDB`.
2. Store **only** the PII-redacted `LegacyApiAdapter` output (already masked and truncated to `outputBudget`) alongside non-sensitive card metadata (`traceId`, `entityId`, `status`).
3. **Never persist `confirmationToken` secrets or `oboToken` headers** in chat message history; store only an anonymized `confirmationTokenId` or audit reference once resolved.
4. Respect enterprise retention policies: bind conversation records to `(tenantId, userId)` so users can only view/export/delete their own sessions (enforce anti-IDOR ownership on `GET/DELETE /ai/conversations/{id}`).

---

## 2. Multi-Turn Context Compaction (上下文裁剪策略)

In multi-turn ERP/CRM conversations, accumulated `tool_result` JSON payloads quickly exhaust the context window and degrade tool-calling accuracy. Apply deterministic server-side compaction before calling the LLM:

1. **Preserve Active Working Set**:
   - Keep the system prompt, the most recent `N` turns (recommended `4–6` turns), any active pending HITL confirmation card, and the current removable **Page Reference Chip** verbatim.
2. **Collapse Older `tool_result` Payloads**:
   - For turns older than the active window, replace bulky table/JSON `tool_result` bodies with a compact structured summary that **retains exact business entity IDs and key outcomes**:
     ```json
     {
       "compacted": true,
       "tool": "order_search",
       "summary": "Returned 12 pending orders (tenant-acme); referenced IDs: ORD-20260410-0088, ORD-20260410-0089",
       "retainedEntityIds": ["ORD-20260410-0088", "ORD-20260410-0089"]
     }
     ```
3. **Never Compact Away Security State**:
   - Never reconstruct or guess expired `confirmationToken` values from compacted history; always require a fresh phase-1 preview if an earlier confirmation expired.

---

## 3. Runtime Kill Switch (一键降级与写操作熔断)

Expose an admin-only runtime feature flag (in the **Model Provider & Governance** configuration page or config center, protected by `ai:provider:manage`) supporting three operational modes without redeploying code:

| Mode | Allowed Capabilities | User-Facing Banner Copy (No Jargon) |
| :--- | :--- | :--- |
| **`normal`** | `L0`/`L1` reads + confirmed `L2` writes (and explicitly opted-in `L3` dual-approval) | *(None)* |
| **`read_only_safe`** *(Write Kill Switch)* | **All `L2`/`L3` mutation tools disabled immediately**; `L0`/`L1` read tools stay online | `当前处于只读保护模式，暂不支持通过对话发起修改或审批，您仍可正常查询数据。` |
| **`disabled`** *(Full AI Kill Switch)* | LLM calls halted; floating entry collapses or routes to Zero-LLM Direct Lookup fallback | `智能助手维护中，您可直接使用单号快速检索或前往对应业务页面操作。` |

- The kill switch MUST be enforced **server-side inside `LegacyApiAdapter`** (returning `PERMISSION_DENIED` with `retryable: false` if a write tool is invoked while `read_only_safe` is active), not merely hidden in the frontend UI.

---

## 4. Zero-LLM Direct Lookup Fallback (无模型直通兜底)

When the configured LLM provider times out, hits rate limits (`HTTP 429`), or is in maintenance (`disabled`), high-frequency exact lookups should still succeed without waiting on a model:

1. **Deterministic Pattern Router**: Match unambiguous business identifiers directly in the workbench backend (e.g., exact order number `ORD-20260410-0088`, invoice number, customer code) and invoke the corresponding **`L1` read-only Adapter** directly under the caller's verified OBO session.
2. **Strict Read-Only Guarantee**: Zero-LLM direct routing MUST **ONLY** trigger `L0`/`L1` read tools—never trigger `L2`/`L3` mutations without explicit LLM + HITL confirmation flow.
3. **Calm Degradation UX**: Render the standard **Structured Business Result Card** with a subtle notice (`已通过快速检索直通返回结果`) plus a deep link to the native legacy page.
