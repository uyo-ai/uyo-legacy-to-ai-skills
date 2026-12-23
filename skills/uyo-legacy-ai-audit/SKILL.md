---
name: uyo-legacy-ai-audit
description: >-
  只读盘点存量业务接口并产出可签字的 L0-L3 风险/权限/工期评估报告，严禁改写任何业务代码。
  Read-only legacy API audit: inventory endpoints, L0-L3 risk & HITL rules, effort estimate.
when_to_use: >-
  默认由总控 uyo-legacy-to-ai 在 Phase 1 编排调用；当用户明确要求“只读盘点接口、评估哪些接口能开放给 AI、
  划分 L0-L3 与人工确认分级、估算改造工作量”时独立触发。
license: MIT
allowed-tools: Read, Grep, Glob, Bash(node:*)
metadata:
  author: uyo
  version: 1.1.0
  display_name: 存量业务接口盘点与权限风险评估（uyo）
  display_name_en: Legacy API Audit & Governance Gate (uyo)
  description_zh: 传统业务系统只读盘点与治理评估 Skill。自动扫描存量 OpenAPI/Swagger 或后端路由，梳理业务功能清单、划分 L0-L3 风险与人工确认（HITL）分级、核对内部权限/数据范围/脱敏规范并估算工作量，强制人工签字确认后再进入开发。
  description_en: Read-only audit and governance planning skill for legacy business APIs. Scans OpenAPI specs or backend routes, classifies L0-L3 risk and HITL rules, surfaces RBAC/PII governance items, estimates effort, and enforces human sign-off before coding.
  examples_zh:
    - "扫描项目的 openapi.json，输出 AI 化改造清单、L0-L3 风险分级与人天评估报告"
    - "只读盘点订单和客户模块 Controller，列出所有需要 OBO 权限校验、脱敏和人工确认的接口"
  examples_en:
    - "Scan openapi.json and produce an L0-L3 risk, RBAC/PII governance, and effort assessment report for sign-off"
    - "Audit our backend controllers read-only to decide which endpoints should be exposed as MCP tools vs denied"
---

# Legacy Business API Audit & Human Sign-Off Gate

Perform a **strictly read-only** audit of an existing business system to produce an executive-ready, machine-verifiable **AI Transformation Assessment & Sign-Off Report**.

> **STRICT READ-ONLY BOUNDARY**: Never call `Write`, `Edit`, or any file-mutating shell commands on application source code during this skill. Your sole deliverable is the assessment report (written only if the user asks to save the report file) and confirmation checklist for human sign-off.

## Inputs to Discover Automatically

1. **API definitions**: OpenAPI / Swagger JSON files (convert YAML to JSON first if using the bundled OpenAPI script), Spring `@RestController`/`@Controller`, NestJS `@Controller`, Express/Fastify routers, FastAPI `@app.*`/`@router.*`, Gin/Echo routes, ASP.NET Core `[Http*]`, Laravel/Symfony routes, or GraphQL/RPC schemas.
2. **Authentication & authorization layer**: middleware, guards, global filters/interceptors (`OncePerRequestFilter`, `HandlerInterceptor`, `APP_GUARD`, `UseAuthorization`), `@PreAuthorize`, `@SaCheckPermission`, RBAC tables, tenant/department filters.
3. **Existing UI entry points**: frontend navigation/layout files to recommend where the AI workbench should live (and detect Brownfield AI/provider modules).

## Step-by-Step Procedure

### Step 1: Extract Raw Endpoint Inventory

Locate the bundled zero-dependency scripts in the `scripts/` folder next to **this `SKILL.md`** (if the bundled script path is unavailable in your host runtime, fall back to manual read-only file inspection):

- If an OpenAPI / Swagger **JSON** file is available, run `scripts/scan-openapi.mjs` (supports local `#/` `$ref`s and prepends `servers`/Swagger `basePath`; YAML specs must be converted to JSON first):
  ```bash
  node <skill-dir>/scripts/scan-openapi.mjs <path-to-openapi.json> --format markdown
  ```
  (Use `--format json` to merge with controller-level auth annotations.)
- If no OpenAPI JSON spec exists, run `scripts/scan-routes.mjs` (read-only static heuristic scanner supporting Spring Boot, Express/NestJS, FastAPI, Go Gin, ASP.NET Core, and Laravel/Symfony; strips comments and detects centralized auth filters):
  ```bash
  node <skill-dir>/scripts/scan-routes.mjs <path-to-backend-src> --format markdown
  ```
  > **Known limitation**: Static route scanning cannot infer DTO/response-body PII fields (`piiScanSupported: false`) and cannot resolve dynamic runtime routes or XML configs—always inspect DTOs and central permission tables manually.

### Step 2: Consolidate into Business Capabilities (Do NOT 1:1 Mirror CRUD)

Review the raw endpoints and propose **business-oriented MCP tools**:
- Merge fragmented lookups (e.g., `GET /orders/{id}` + `GET /orders/{id}/items` + `GET /orders/{id}/logistics`) into one coherent read tool (`order_get_detail`) when an LLM needs the combined context.
- Exclude internal plumbing endpoints (`/health`, `/metrics`, `/internal/*`, debug endpoints).
- Keep the initial tool catalog focused (recommended **<= 25 tools per domain/role**) to prevent context bloat and tool-selection confusion.

### Step 3: Classify Risk Tiers (`L0`–`L3`) & HITL Confirmation Rules

Read `references/permission-hitl-matrix.md` (relative to this `SKILL.md`) and assign every proposed tool:
- **Risk tier**: `L0`, `L1`, `L2`, or `L3`
- **Permission code & data scope (anti-IDOR)**: exact RBAC code + row-level ownership isolation (`self` / `department` / `tenant` / `org-wide`)
- **Human confirmation (HITL)**: `none`, `confirm_card` / `editable_draft_card` / `diff_confirm_card` (mandatory for `L2`), or `deny-by-default / dual_approval` (`L3`)
- **PII / secret fields to redact**: phone, email, ID card, bank account, salary, credentials, raw tokens
- **Idempotency, write-timeout no-retry & audit requirements**: required for all `L2`/`L3` tools

### Step 4: Estimate Effort & Adaptation Strategy

Classify each tool's implementation effort honestly:
- **S (0.25–0.5d)**: Clean existing read API, thin adapter with OBO auth + pagination cap + redaction.
- **M (0.5–1.5d)**: Requires aggregating 2–3 legacy endpoints, DTO normalization, or adding HITL confirmation token flow.
- **L (1.5–3d)**: Legacy endpoint lacks granular permission check, lacks idempotency key, mixes side effects into GET, or requires backend refactoring before safe AI exposure.
- **Exclude**: Too risky, low AI value, or violates compliance boundaries.

Also estimate shared foundation work separately (Adapter base, MCP wiring / Brownfield reuse, Native UI workbench).

### Step 5: Produce the Report & Stop at the Human Gate

Render the report strictly following `templates/assessment-report.md` (relative to this `SKILL.md`), including the machine-readable `sign_off` block at the top (`status: pending`, `approved_by`, `approved_at`, `scope_sha256`), plus:
1. Detected system profile (backend, auth, frontend UI kit, Brownfield AI inventory)
2. Proposed Tool & Capability Table (`L0`–`L3`, HITL, permission, effort)
3. Excluded / Denied-by-Default Endpoints (with explicit rationale)
4. **Internal Governance Items Requiring Human Confirmation** (RBAC, anti-IDOR data scope, PII masking, HITL copy, write-timeout no-retry, audit retention)
5. Effort Breakdown (Foundation + Per-Module + Total)
6. Explicit **Human Sign-Off Checklist**

**STOP HERE.** Ask the user to review, edit, and sign off on the report (setting `sign_off.status: approved`) before proceeding to `uyo-mcp-tool-standard`, `uyo-legacy-api-adapter`, or `uyo-native-ai-workbench`.
