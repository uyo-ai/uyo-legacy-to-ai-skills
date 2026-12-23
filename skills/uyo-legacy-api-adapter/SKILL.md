---
name: uyo-legacy-api-adapter
description: >-
  为存量业务接口生成非侵入式中间适配层（OBO 权限透传、脱敏、L2/L3 人工确认令牌、幂等键与审计），含 TS/Java/Python/Go/C#/PHP 核心模板。
  Generate non-invasive intermediate API adapters with OBO auth, HITL tokens, PII redaction, and audit logs.
when_to_use: >-
  默认由总控 uyo-legacy-to-ai 在 Phase 3 编排调用；当用户明确要求基于 tool-manifest.json 编写中间适配类、
  落地 OBO/HITL/脱敏/审计包装层或编写 Adapter 安全单测时独立触发。
license: MIT
metadata:
  author: uyo
  version: 1.1.0
  display_name: 非侵入式存量接口中间适配层（uyo）
  display_name_en: Non-Invasive Legacy API Adapter Layer (uyo)
  description_zh: 非侵入式传统业务接口中间适配层 Skill。统一收口 OBO 当前登录用户身份透传、RBAC 与行级数据范围校验、敏感字段脱敏、响应截断、L2/L3 服务端单次 confirmationToken 与双人审批校验及全量审计日志，内置 TypeScript/Java/Python/Go/C#/PHP 六套核心参考模板。
  description_en: Generates a non-invasive intermediate Adapter layer bridging legacy business APIs to MCP tools with OBO user auth, RBAC checks, PII redaction, server-side HITL & dual-approval tokens, and audit logging (TS/Java/Python/Go/C#/PHP core templates).
  examples_zh:
    - "基于确认后的 tool-manifest.json 为 Spring Boot 订单服务生成非侵入式中间适配类和单元测试"
    - "用 TypeScript 生成带 OBO 鉴权、手机号脱敏和单次 confirmationToken 防重放校验的 MCP Adapter"
  examples_en:
    - "Generate non-invasive Spring Boot Adapter classes and unit tests from our validated tool-manifest.json"
    - "Implement a TypeScript MCP Adapter with OBO auth, PII masking, single-use confirmation tokens, and audit logs"
---

# Non-Invasive Legacy API Adapter Layer

Implement a dedicated **intermediate Adapter layer** between the AI/MCP runtime and your legacy business services so legacy code remains clean and governance rules are enforced in one auditable place.

## Mandatory Pre-Implementation Policy Check

Before writing any Adapter class, verify these internal rules are explicitly confirmed (either in the signed-off Assessment Report or directly with the user):
1. **Auth Context Extraction**: Exact mechanism to read verified `userId`, `tenantId`, `departmentId`, `permissions`, and raw `oboToken` from the incoming request/session.
2. **RBAC & Anti-IDOR Data Scope**: Confirm permission codes AND how row-level ownership (`tenantId`/`departmentId`/`ownerId`) is verified before returning or mutating a record by ID.
3. **PII Redaction Rules**: Exact fields and masking patterns (e.g., phone, email, ID number, bank card).
4. **Confirmation Token Store**: Atomic storage backend (Redis compare-and-delete / DB transaction; in-memory reference included in TS template for single-node dev/testing only) and TTL (default `300s`).
5. **Audit Sink**: Structured log or audit table receiving every tool invocation record (including failed serialization / denied calls).

## 8-Stage Adapter Execution Contract

The bundled templates are **framework-agnostic core Adapter classes** that implement **Stages 1, 2 (RBAC), 4 (HITL + `idempotencyKey`), 5 (invocation + write-timeout no-retry + error sanitization), 6 (PII redaction), and 8 (audit logging)** out of the box, with explicit `TODO(guard)` hooks for project-specific **Stage 2 (row-level anti-IDOR), Stage 3 (input schema validation), and Stage 7 (`maxItems`/`maxBytes` truncation—implemented in TS, wire in other languages)**:

1. **Extract Verified Auth Context (OBO)** *(Built-in)* — Reject with `PERMISSION_DENIED` if unauthenticated. Never read caller identity from LLM tool arguments.
2. **Enforce RBAC & Anti-IDOR Ownership** *(RBAC built-in; wire `TODO(guard): anti-IDOR` per entity)* — Verify `requiredPermissions` and enforce tenant/department/owner resource ownership before returning or mutating any record by ID.
3. **Validate & Normalize Input** *(`TODO(guard): Stage 3`)* — Enforce strict JSON Schema bounds (`pageSize <= 50`, string lengths, enums) inside the Adapter.
4. **Enforce Server-Side HITL Confirmation (`L2` / `L3` only)** *(Built-in)* —
   - Compute `argsHash = sha256(canonicalJson(businessArgs))` **inside `try`** (so serialization errors still hit `finally` auditing), using cross-language canonical UTF-8 JSON (recursive key sorting, no HTML escaping of `<>&`). Strip control keys (`confirmationToken`, `approvalRequestId`).
   - Build `confirmationRequest.summary` strictly from the declared `summaryFields` allowlist + PII redaction (**fail-closed**: if `summaryFields` is empty and no custom builder is supplied, return `{}` rather than echoing raw arguments).
   - **L2 (`confirm_card`)**: bind single-use token to `(userId, toolName, argsHash)`.
   - **L2 (`editable_draft_card` / `diff_confirm_card`)**: compute `lockedArgsHash` over non-editable fields (`businessArgs` minus `editableFields`) and bind the token to `lockedArgsHash`. Frontend submits edits directly to a controlled commit endpoint (never back through the LLM).
   - **L3 (`dual_approval`)**: ALWAYS hash full `businessArgs` (never allow `editableFields` downgrade) and enforce an independent server-side approval record where `approverId != requesterId`.
   - Extract or generate `idempotencyKey` for `L2`/`L3` mutations and forward it to the legacy service + audit log.
5. **Invoke Legacy Service / Endpoint (No Auto-Retry on Write Timeout)** *(Built-in)* — Forward OBO credentials + `idempotencyKey` + `traceId`. Sanitize upstream errors; for `L2`/`L3` mutations ALWAYS return `retryable: false` with guidance to query status or reconcile `idempotencyKey`.
6. **Redact PII & Strip Internal Fields** *(PII redaction built-in; wire field allowlist per DTO)* — Mask configured PII fields recursively before returning to the LLM.
7. **Apply Output Truncation Budget** *(Built-in in TS; wire `TODO(guard): maxItems/maxBytes` per language)* — Enforce `maxItems <= 50` and `maxBytes <= 32768`; attach `truncated: true` if trimmed.
8. **Emit Audit Log** *(Built-in in `finally`)* — Record `traceId`, `conversationId`, `userId`, `tenantId`, `toolName`, `riskTier`, `confirmationTokenId`, `idempotencyKey`, `argsHash`, `lockedArgsHash`, `status`, and `latencyMs`.

## Framework-Agnostic Core Reference Templates & Eval Harness

All templates in `templates/` (relative to this `SKILL.md`) are pure framework-agnostic core classes—wire them into your web framework's controller/router/MCP handler (5–15 lines of glue code):

- **TypeScript / Node** (includes reference atomic `InMemoryConfirmationStore` with L3 `approverId !== requesterId`): `templates/typescript-adapter.ts`
- **Java (17+)**: `templates/java-spring-adapter.java`
- **Python (3.10+)**: `templates/python-fastmcp-adapter.py`
- **Go (1.21+)**: `templates/go-gin-adapter.go`
- **C# (.NET 8+, handles `JsonElement`)**: `templates/csharp-aspnet-adapter.cs`
- **PHP (8.1+)**: `templates/php-laravel-adapter.php`
- **Security & Governance Eval Baseline**: `templates/eval-cases.sample.json` (13 stack-agnostic regression test specs)
- **Reference Order-System Eval Runner**: `scripts/run-eval.mjs` (runs the 13 cases against the bundled order-system reference adapter or a `localhost`/`127.0.0.1` adapter exposing the same contract)

## OpenAI-Compatible & Private Model Gateway Resilience

When the MCP runtime sits behind private deployments (vLLM, Ollama, LiteLLM, OneAPI) or third-party OpenAI-compatible gateways:
- Strip unsupported vendor-only JSON Schema flags (e.g., `strict: true`) at the model-adapter edge if the gateway rejects them, while keeping full JSON Schema validation enforced inside `LegacyApiAdapter`.
- Never relax OBO authentication, RBAC/IDOR checks, `summaryFields`/PII redaction, or HITL token validation during model fallback or retry.

## Required Unit Tests for Every Generated Adapter

Translate all 13 cases in `templates/eval-cases.sample.json` into automated unit/integration tests for your target stack, verifying at least:
1. Unauthenticated or missing-permission caller is rejected with `PERMISSION_DENIED` before calling the legacy service.
2. LLM-forged caller fields (`tenantId`, `userId`, `operatorId`) cannot override verified OBO caller context, and cross-tenant IDOR access is rejected.
3. `L2` tool called without `confirmationToken` returns `CONFIRMATION_REQUIRED` with a fail-closed, projected & PII-redacted `summary` and performs **zero** downstream writes.
4. `L2` tool rejects replayed, expired, wrong-user, or mutated-argument `confirmationToken` (and for `editable_draft_card`, allows whitelisted `editableFields` while rejecting locked-field mutations).
5. `L3` tool rejects self-approval (`approverId == requesterId`) and requires independent server-side dual approval.
6. `L1` read tool masks configured PII fields and enforces `maxItems`/`maxBytes`, while `L2`/`L3` upstream timeouts return sanitized `UPSTREAM_ERROR` with `retryable: false`.
