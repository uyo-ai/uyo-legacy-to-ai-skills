# Risk, Permission & Human-in-the-Loop (HITL) Classification Matrix

Use this normative policy matrix during `uyo-legacy-ai-audit` and `uyo-legacy-api-adapter`. Any deviation must be explicitly signed off by the system owner in the Assessment Report.

---

## 1. Risk Tiers (`L0`–`L3`)

| Tier | Definition | Typical Legacy Endpoints | Default AI Exposure | HITL Confirmation | Server Guardrails |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **L0** | Public or static reference reads | Dictionaries, enum lists, status codes, public docs, help articles | Allow | None | Authenticated session, output size cap |
| **L1** | Scoped business reads | Query orders, search customers, view ticket detail, read inventory, analytics summaries | Allow | None | **Mandatory OBO user token**, existing RBAC check, row-level data scope (`self`/`dept`/`tenant`), pagination cap (`<= 50` rows), PII redaction |
| **L2** | Single-record creation, update, or standard workflow action | Create draft order, update customer remark, submit leave/expense request, approve standard task, add comment | Allow **with HITL** | **Mandatory** — UI confirmation card showing exact target & parameters + server-side `confirmationToken` | Mandatory OBO user token, RBAC check, strict schema validation, idempotency key, single-use short-TTL confirmation token (e.g., 5 min), structured audit log |
| **L3** | Destructive, irreversible, batch, financial, or security-sensitive mutation | Delete records, batch update/import, refund/payout/transfer, change user roles/permissions, export full database, alter system config | **Deny by default** | Must stay excluded unless explicitly opted-in with dual-step approval / elevated verification | Explicit allowlist opt-in, mandatory HITL + secondary verification (if applicable), strict rate limit, immutable audit log |

---

## 2. Automatic Escalation Triggers

Escalate an endpoint by at least one tier (often directly to `L2` or `L3`) if **any** of the following apply:
- **HTTP method lies**: a `GET` endpoint triggers writes, emails, webhooks, or external side effects → escalate to `L2` (and flag legacy cleanup).
- **Batch / wildcard scope**: accepts an array of IDs (`ids[]`), `all=true`, or filter-based bulk mutation → escalate to `L3`.
- **Financial or legal impact**: touches money, pricing, discounts, invoices, contracts, refunds, payouts → minimum `L2`, default `L3`.
- **Privilege / identity boundary**: manages users, roles, ACLs, API keys, webhooks, tenant settings → `L3` (deny by default).
- **External communication**: sends SMS, email, push notification, or messages to external customers → minimum `L2` with preview of recipient & body.
- **Unbounded export / dump**: returns > 100 rows or binary dump of customer PII → do not expose raw dump to LLM; either aggregate/paginate (`L1`) or deny (`L3`).

---

## 3. Internal Governance Checklist (Must Confirm with System Owner)

Before writing any Adapter code, obtain explicit answers for each item:

1. **Identity & OBO Propagation**
   - How is the current human user's identity passed from the AI workbench to the Adapter (e.g., `Authorization: Bearer <jwt>`, session cookie, signed internal header)?
   - Confirm that **zero** shared admin/service-account credentials are used to bypass user permissions.
2. **RBAC & Permission Code Mapping**
   - For each exposed tool, what is the exact permission code (e.g., `order:read`, `order:approve`)?
   - Does the legacy endpoint enforce RBAC internally, or must the Adapter check it explicitly before forwarding?
3. **Row-Level Data Scope & Anti-IDOR Ownership (Horizontal Privilege Escalation)**
   - Is data scoped by `ownerId` (self), `departmentId`, `orgId`, or `tenantId`?
   - **Anti-IDOR Rule**: Having a functional RBAC code (e.g., `order:read` or `order:approve`) is **NOT sufficient**. For any single-record lookup or mutation by ID (`orderNo`, `customerId`, `contractId`), the Adapter or legacy service MUST verify that the target record belongs to the verified OBO caller's `tenantId` / `departmentId` / `ownerId` scope—rejecting cross-tenant/cross-department access with `NOT_FOUND` or `PERMISSION_DENIED` (zero data leak).
   - Can an LLM-supplied argument (like `userId` or `tenantId`) override the caller's identity? (**Rule: NEVER trust caller identity fields from LLM arguments; always inject from verified auth context.**)
4. **PII & Sensitive Field Redaction**
   - Which fields must be masked or stripped before returning tool output to the LLM (e.g., mobile numbers `138****1234`, national IDs, bank cards, emails, passwords, internal secrets)?
5. **HITL Confirmation & Write Timeout No-Auto-Retry Rules**
   - Which `L2` tools require confirmation on every call (`confirm_card` vs `editable_draft_card` / `diff_confirm_card` with `lockedArgsHash` + `editableFields` allowlist)?
   - What human-readable summary fields must appear on the confirmation card (target entity, key amount/status diff, impact description, with PII redacted)?
   - Confirmation token TTL (recommended `300s`), single-use enforcement, and binding to `(userId, toolName, canonicalArgsHash)` (or `lockedArgsHash` for `editable_draft_card`/`diff_confirm_card`).
   - **Write-Timeout No-Auto-Retry Rule**: When an `L2`/`L3` mutation times out or fails upstream, the Adapter MUST return `retryable: false` and instruct the model/user to query current state or reconcile with the original `idempotencyKey`—never auto-retry writes silently.
6. **Audit & Compliance**
   - Where must AI tool invocation logs be persisted (existing audit table, log sink, OpenTelemetry)?
   - Required fields: `traceId`, `conversationId`, `userId`, `tenantId`, `toolName`, `riskTier`, `confirmedBy`, `confirmationTokenId`, `redactedArgs`, `status`, `latencyMs`.
