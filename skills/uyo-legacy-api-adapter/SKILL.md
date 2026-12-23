---
name: uyo-legacy-api-adapter
version: 1.0.0
display_name: 非侵入式存量接口中间适配层（uyo）
display_name_en: Non-Invasive Legacy API Adapter Layer (uyo)
description: Generates a non-invasive intermediate Adapter/Facade layer (by uyo) that bridges existing business APIs/services to standardized MCP tools. Enforces On-Behalf-Of (OBO) user identity passthrough, internal RBAC and data-scope verification, input validation, PII redaction, response truncation, server-side HITL confirmation token verification, idempotency, and audit logging. Ships reference templates for TypeScript/Node, Java Spring Boot, Python FastAPI/FastMCP, Go Gin, C# ASP.NET Core, and PHP Laravel. Use when implementing an intermediate adapter class for legacy endpoints (中间适配类、适配已有业务接口、权限透传、敏感字段脱敏、人工确认凭证校验).
description_zh: 非侵入式传统业务接口中间适配层 Skill。统一收口 OBO 当前登录用户身份透传、RBAC 与行级数据范围校验、敏感字段脱敏、响应截断、L2/L3 服务端单次 confirmationToken 与双人审批校验及全量审计日志，内置 TypeScript/Java/Python/Go/C#/PHP 六套参考模板。
description_en: Generates a non-invasive 8-stage intermediate Adapter layer bridging legacy business APIs to MCP tools with OBO user auth, RBAC checks, PII redaction, server-side HITL & dual-approval tokens, and audit logging (TS/Java/Python/Go/C#/PHP templates).
author: uyo
license: MIT
examples_zh:
  - "基于确认后的 tool-manifest.json 为 Spring Boot 订单服务生成非侵入式中间适配类和单元测试"
  - "用 TypeScript 生成带 OBO 鉴权、手机号脱敏和单次 confirmationToken 防重放校验的 MCP Adapter"
examples_en:
  - "Generate non-invasive Spring Boot Adapter classes and unit tests from our validated tool-manifest.json"
  - "Implement a TypeScript MCP Adapter with OBO auth, PII masking, single-use confirmation tokens, and audit logs"
metadata:
  author: uyo
---

# Non-Invasive Legacy API Adapter Layer

Implement a dedicated **intermediate Adapter layer** between the AI/MCP runtime and your legacy business services so legacy code remains clean and governance rules are enforced in one auditable place.

## Mandatory Pre-Implementation Policy Check

Before writing any Adapter class, verify these internal rules are explicitly confirmed (either in the signed-off Assessment Report or directly with the user):
1. **Auth Context Extraction**: Exact mechanism to read verified `userId`, `tenantId`, `departmentId`, `permissions`, and raw `oboToken` from the incoming request/session.
2. **RBAC & Data Scope**: Confirm whether the Adapter checks `requiredPermissions` up front AND forwards `oboToken` to the downstream service for defense-in-depth.
3. **PII Redaction Rules**: Exact fields and masking patterns (e.g., phone, email, ID number, bank card).
4. **Confirmation Token Store**: Storage backend (Redis / DB / in-memory for single-node dev) and TTL (default `300s`) for `L2`/`L3` confirmation tokens.
5. **Audit Sink**: Structured log or audit table receiving every tool invocation record.

## Adapter Execution Pipeline (Must Follow in Order)

Every Adapter method MUST execute these 8 stages in strict order:

1. **Extract Verified Auth Context (OBO)** — Reject with `PERMISSION_DENIED` if unauthenticated. Never read caller identity from LLM tool arguments.
2. **Enforce RBAC, Data Scope & Anti-IDOR Ownership** — Verify `requiredPermissions` against verified user context AND enforce tenant/department/owner resource ownership (preventing horizontal privilege escalation / cross-tenant IDOR where a user has `order:read` but queries another tenant's `orderId`).
3. **Validate & Normalize Input** — Enforce strict schema bounds (`pageSize <= 50`, string lengths, enums).
4. **Enforce Server-Side HITL Confirmation (`L2` / `L3` only)** —
   - Compute `argsHash = sha256(canonicalJson(businessArgs))` using **recursive deterministic key sorting** (never shallow map sorting or `.toString()`). Strip control arguments (`confirmationToken`, `approvalRequestId`) before hashing.
   - Build `confirmationRequest.summary` by projecting only the declared `hitl.summaryFields` allowlist and running PII redaction on it—never echo raw sensitive arguments back to the frontend or LLM transcript.
   - **L2 (`confirm_card`)**: if `confirmationToken` is absent, issue a single-use token bound to `(userId, toolName, argsHash)` (`TTL = 300s`) and return `CONFIRMATION_REQUIRED` without mutating state. On retry, atomically verify & consume.
   - **L2 (`editable_draft_card` / `diff_confirm_card`)**: compute `lockedArgsHash` over **only non-editable fields** (`businessArgs` minus `editableFields`) and bind the single-use `confirmationToken` to `lockedArgsHash`. Any change to locked fields (such as target ID, tenant, or locked amount) fails token verification immediately, while edits within `editableFields` are submitted directly from the frontend to a controlled commit endpoint (never bounced back through the LLM), re-validated, and audited with both `lockedArgsHash` and final `argsHash`.
   - **L3 (`dual_approval`)**: ALWAYS hash full `businessArgs` (never allow `editableFields` downgrade) and enforce an independent server-side approval record where `approverId != requesterId` and `argsHash` matches (never accept `approverId` from LLM tool arguments).
5. **Invoke Legacy Service / Endpoint (No Auto-Retry on Write Timeout)** — Forward the user's OBO credentials + `idempotencyKey` (for writes) + `traceId`. Sanitize all upstream/store errors so raw SQL or stack traces never reach the LLM. **CRITICAL**: For `L2`/`L3` mutations, upstream timeouts or errors MUST return `retryable: false` with a `suggestedAction` instructing to query current status or reconcile with the original `idempotencyKey`—never auto-retry a write on timeout.
6. **Redact PII & Strip Internal Fields** — Apply field allowlist and PII masking before touching the LLM response.
7. **Apply Output Truncation Budget** — Enforce `maxItems` and `maxBytes`; attach `truncated: true` metadata if trimmed.
8. **Emit Audit Log** — Record `traceId`, `conversationId`, `userId`, `tenantId`, `toolName`, `riskTier`, `confirmationTokenId`, redacted args, outcome, and latency (in a `finally` block).

## Language Reference Templates & Regression Eval Baseline

Pick the template matching the target repository's backend stack (or mirror the exact 8-stage contract if using another language like Ruby on Rails, Kotlin, or Rust):

- **TypeScript / Node (NestJS / Express / Next.js / MCP SDK)**: `templates/typescript-adapter.ts`
- **Java (Spring Boot / Spring AI)**: `templates/java-spring-adapter.java`
- **Python (FastAPI / FastMCP)**: `templates/python-fastmcp-adapter.py`
- **Go (Gin / Hertz / standard `net/http`)**: `templates/go-gin-adapter.go`
- **C# (ASP.NET Core / .NET 8+)**: `templates/csharp-aspnet-adapter.cs`
- **PHP (Laravel / Symfony / ThinkPHP)**: `templates/php-laravel-adapter.php`
- **Security & Governance Eval Baseline & Runner**: `templates/eval-cases.sample.json` (13 stack-agnostic regression test cases, including anti-IDOR, `editable_draft_card` `lockedArgsHash`, and write-timeout no-retry) + executable zero-dependency runner `scripts/run-eval.mjs` (`--endpoint http://localhost:PORT/invoke` for live local adapters)

## OpenAI-Compatible & Private Model Gateway Resilience

When the MCP runtime sits behind private deployments (vLLM, Ollama, LiteLLM, OneAPI) or third-party OpenAI-compatible gateways:
- Strip unsupported vendor-only JSON Schema flags (e.g., `strict: true`) at the model-adapter edge if the gateway rejects them, while keeping full JSON Schema validation enforced inside `LegacyApiAdapter`.
- Never relax OBO authentication, RBAC checks, `summaryFields`/PII redaction, or HITL token validation during model fallback or retry.

## Required Unit Tests for Every Generated Adapter

Convert `templates/eval-cases.sample.json` into automated unit/integration tests for your target stack, verifying at least:
1. Unauthenticated or missing-permission caller is rejected with `PERMISSION_DENIED` before calling the legacy service.
2. LLM-forged caller fields (`tenantId`, `userId`, `operatorId`) cannot override verified OBO caller context.
3. `L2` tool called without `confirmationToken` returns `CONFIRMATION_REQUIRED` with a projected & PII-redacted `summary` and performs **zero** downstream writes.
4. `L2` tool rejects replayed, expired, wrong-user, or mutated-argument `confirmationToken` (including nested object mutations).
5. `L3` tool rejects self-approval (`approverId == requesterId`) and requires independent server-side dual approval.
6. `L1` read tool masks configured PII fields, truncates oversized responses to `outputBudget`, and sanitizes upstream SQL/stack errors into `UPSTREAM_ERROR`.
