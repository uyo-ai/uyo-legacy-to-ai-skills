---
name: uyo-legacy-api-adapter
version: 1.0.0
display_name: 非侵入式存量接口中间适配层（uyo）
display_name_en: Non-Invasive Legacy API Adapter Layer (uyo)
description: Generates a non-invasive intermediate Adapter/Facade layer (by uyo) that bridges existing business APIs/services to standardized MCP tools. Enforces On-Behalf-Of (OBO) user identity passthrough, internal RBAC and data-scope verification, input validation, PII redaction, response truncation, server-side HITL confirmation token verification, idempotency, and audit logging. Ships reference templates for TypeScript/Node, Java Spring Boot, Python FastAPI/FastMCP, and Go Gin. Use when implementing an intermediate adapter class for legacy endpoints (中间适配类、适配已有业务接口、权限透传、敏感字段脱敏、人工确认凭证校验).
description_zh: 非侵入式传统业务接口中间适配层 Skill。统一收口 OBO 当前登录用户身份透传、RBAC 与行级数据范围校验、敏感字段脱敏、响应截断、L2/L3 服务端单次 confirmationToken 校验与全量审计日志，内置 TypeScript/Java/Python/Go 参考模板。
description_en: Generates a non-invasive 8-stage intermediate Adapter layer bridging legacy business APIs to MCP tools with OBO user auth, RBAC checks, PII redaction, server-side HITL confirmation tokens, and audit logging (TS/Java/Python/Go templates).
author: uyo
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
2. **Enforce RBAC & Data Scope** — Verify `requiredPermissions` against verified user context.
3. **Validate & Normalize Input** — Enforce strict schema bounds (`pageSize <= 50`, string lengths, enums).
4. **Enforce Server-Side HITL Confirmation (`L2` / `L3` only)** —
   - Compute `argsHash = sha256(canonicalJson(businessArgs))`.
   - If `confirmationToken` is absent: issue a single-use token bound to `(userId, toolName, argsHash)` with `TTL = 300s` and return `{ ok: false, error: { code: "CONFIRMATION_REQUIRED", confirmationRequest: ... } }` **without** calling the legacy API.
   - If `confirmationToken` is present: atomically verify & consume token (must match `userId`, `toolName`, `argsHash`, unexpired, unused). Reject mismatches with `PERMISSION_DENIED`.
5. **Invoke Legacy Service / Endpoint** — Forward the user's OBO credentials + `idempotencyKey` (for writes) + `traceId`.
6. **Redact PII & Strip Internal Fields** — Apply field allowlist and PII masking before touching the LLM response.
7. **Apply Output Truncation Budget** — Enforce `maxItems` and `maxBytes`; attach `truncated: true` metadata if trimmed.
8. **Emit Audit Log** — Record `traceId`, `conversationId`, `userId`, `tenantId`, `toolName`, `riskTier`, `confirmationTokenId`, redacted args, outcome, and latency (in a `finally` block).

## Language Reference Templates

Pick the template matching the target repository's backend stack (or mirror the exact 8-stage contract if using another language like C#/.NET, PHP/Laravel, or Ruby):

- **TypeScript / Node (NestJS / Express / Next.js / MCP SDK)**: `templates/typescript-adapter.ts`
- **Java (Spring Boot / Spring AI)**: `templates/java-spring-adapter.java`
- **Python (FastAPI / FastMCP)**: `templates/python-fastmcp-adapter.py`
- **Go (Gin / Hertz / standard `net/http`)**: `templates/go-gin-adapter.go`

## Required Unit Tests for Every Generated Adapter

Always generate unit tests verifying at least:
1. Unauthenticated or missing-permission caller is rejected with `PERMISSION_DENIED` before calling the legacy service.
2. `L2` tool called without `confirmationToken` returns `CONFIRMATION_REQUIRED` and performs **zero** downstream writes.
3. `L2` tool rejects a replayed, expired, wrong-user, or mutated-argument `confirmationToken`.
4. `L2` tool succeeds once with a valid `confirmationToken`, forwards OBO auth + idempotency key, and emits an audit log.
5. `L1` read tool masks configured PII fields and truncates oversized lists to `maxItems`.
