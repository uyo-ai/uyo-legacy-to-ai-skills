# AI Modernization Assessment & Governance Sign-Off Report

> **Status**: `PENDING HUMAN SIGN-OFF` — Do NOT modify code or generate adapters until `sign_off.status` below is explicitly set to `approved`.

```yaml
sign_off:
  status: pending
  approved_by: "<reviewer-name>"
  approved_at: "<ISO-8601-timestamp>"
  scope_sha256: "<sha256-of-approved-tool-scope>"
```

## 1. Detected System Profile

| Dimension | Detected Value | Notes / Gaps to Confirm |
| :--- | :--- | :--- |
| **Target Modules / Scope** | `<e.g., Order & Inventory>` | |
| **Backend Stack** | `<e.g., Java 17 / Spring Boot 3.2>` | |
| **API Spec Source** | `<e.g., openapi.json / @RestController>` | |
| **Auth & RBAC Mechanism** | `<e.g., JWT + Spring Security @PreAuthorize>` | |
| **Multi-Tenant / Data Scope** | `<e.g., tenantId + deptId from JWT>` | |
| **Frontend Stack & UI Kit** | `<e.g., Vue 3 + Element Plus / React + AntD>` | |
| **Design Tokens Source** | `<e.g., src/styles/tokens.css>` | |

---

## 2. Proposed AI Tool Inventory & Governance Matrix

| # | Proposed Tool Name | Source Legacy Endpoint(s) | Business Purpose | Risk Tier | Permission / Data Scope | HITL Required | Adaptation Strategy | Effort |
| :--- | :--- | :--- | :--- | :---: | :--- | :---: | :--- | :---: |
| 1 | `domain_action_object` | `GET /api/v1/...` | ... | `L1` | `domain:read` · `tenant` | No | Adapter (pagination + redaction) | `S (0.5d)` |
| 2 | `domain_submit_action` | `POST /api/v1/...` | ... | `L2` | `domain:write` · `self/dept` | **Yes** | Adapter (HITL token + idempotency) | `M (1.0d)` |

---

## 3. Excluded / Denied-by-Default Endpoints

| Legacy Endpoint | Risk Tier | Reason for Exclusion | Re-Enable Condition |
| :--- | :---: | :--- | :--- |
| `DELETE /api/v1/...` | `L3` | Irreversible destructive delete | Explicit security sign-off + dual approval |
| `POST /api/v1/batch-...` | `L3` | Unbounded batch mutation | Add batch size cap + async job review |

---

## 4. Internal Governance Rules Requiring Human Confirmation

Please review and confirm (or amend) each policy before implementation:

- [ ] **Identity Propagation (OBO)**: Confirmed that AI Workbench passes active user token/session; Adapter extracts `userId`/`tenantId` strictly from auth context (never from LLM arguments).
- [ ] **RBAC Verification**: Confirmed permission codes in Section 2 match production RBAC policies.
- [ ] **PII Redaction List**: Confirmed fields to mask/strip before sending to LLM: `<list fields, e.g., phone, idCard, bankAccount, email>`.
- [ ] **HITL Confirmation Policy**: Confirmed all `L2` tools use frontend confirmation card + server-side single-use `confirmationToken` bound to `(userId, toolName, argsHash)` with `300s` TTL.
- [ ] **Output & Token Budget**: Confirmed list queries default to `pageSize <= 20` (hard max `50`) and response payload cap `<= 16 KB`.
- [ ] **Audit Logging**: Confirmed audit sink `<e.g., sys_ai_audit_log / structured JSON log>` and retention policy.
- [ ] **Workbench UI Style Preview**: Confirmed **(1) Homepage Preset** (`H1` AI Centerpiece / `H2` Dashboard Fusion / `H3` Legacy + Global Trigger), **(2) Business Module Preset** (`B1` Floating AI + Page Reference / `B2` Split Drawer / `B3` Inline Action), and **(3) Admin Model Provider Configuration** scope.

---

## 5. Effort Estimate Summary

| Workstream | Scope | Estimated Effort | Dependencies / Risks |
| :--- | :--- | :---: | :--- |
| **Shared Foundation** | Adapter base, OBO auth extractor, HITL confirmation token store, PII redactor, audit logger | `<e.g., 1.5d>` | Auth context header format |
| **MCP Tool Layer** | Manifest, schemas, MCP server / gateway wiring, unit tests | `<e.g., 1.0d>` | Transport choice (Streamable HTTP) |
| **Domain Adapters** | `<N>` approved tools (`S`/`M`/`L` sum) | `<e.g., 2.5d>` | Any legacy API missing idempotency |
| **Native AI Workbench UI** | Host-styled UI previews, AI dialog (model/thinking/web-search controls), floating page-reference launcher, HITL cards & admin Model Provider Configuration page | `<e.g., 2.5d>` | Existing design system primitives |
| **Total** | | **`<e.g., 7.0d>`** | |

---

## 6. Human Sign-Off

- **Approved Scope**: `[ ] Approve as listed` / `[ ] Approve with edits noted below`
- **Edits / Overrides**: `<none>`
- **Approved By / Date**: `<name / date>`
