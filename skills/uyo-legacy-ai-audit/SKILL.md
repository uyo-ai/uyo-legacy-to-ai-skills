---
name: uyo-legacy-ai-audit
version: 1.0.0
display_name: 存量业务接口盘点与权限风险评估（uyo）
display_name_en: Legacy API Audit & Governance Gate (uyo)
description: Read-only audit and governance planning skill by uyo for legacy business systems. Scans existing OpenAPI/Swagger specs or backend controllers/routes, groups endpoints into LLM-friendly business tools, classifies L0-L3 risk and Human-in-the-Loop (HITL) confirmation requirements, surfaces internal permission/data-scope/PII rules to verify, estimates effort, and enforces a mandatory human sign-off gate before any code changes. Use when auditing legacy APIs for AI enablement, assessing permissions and HITL rules, or estimating AI modernization workload (存量接口盘点、权限评估、人工确认分级、AI 改造功能清单与工作量评估).
description_zh: 传统业务系统只读盘点与治理评估 Skill。自动扫描存量 OpenAPI/Swagger 或后端路由，梳理业务功能清单、划分 L0-L3 风险与人工确认（HITL）分级、核对内部权限/数据范围/脱敏规范并估算工作量，强制人工签字确认后再进入开发。
description_en: Read-only audit and governance planning skill for legacy business APIs. Scans OpenAPI specs or backend routes, classifies L0-L3 risk and HITL rules, surfaces RBAC/PII governance items, estimates effort, and enforces human sign-off before coding.
author: uyo
license: MIT
examples_zh:
  - "扫描项目的 openapi.json，输出 AI 化改造清单、L0-L3 风险分级与人天评估报告"
  - "只读盘点订单和客户模块 Controller，列出所有需要 OBO 权限校验、脱敏和人工确认的接口"
examples_en:
  - "Scan openapi.json and produce an L0-L3 risk, RBAC/PII governance, and effort assessment report for sign-off"
  - "Audit our backend controllers read-only to decide which endpoints should be exposed as MCP tools vs denied"
metadata:
  author: uyo
---

# Legacy Business API Audit & Human Sign-Off Gate

Perform a **strictly read-only** audit of an existing business system to produce an executive-ready **AI Transformation Assessment & Sign-Off Report**.

**Never edit application source code during this skill.** Your sole deliverable is a verified inventory, governance matrix, effort estimate, and confirmation checklist for human sign-off.

## Inputs to Discover Automatically

1. **API definitions**: OpenAPI / Swagger JSON or YAML files, Spring `@RestController`, NestJS `@Controller`, FastAPI `@app.*` / `@router.*`, Gin/Echo routes, Express/Koa routers, or RPC proto files.
2. **Authentication & authorization layer**: middleware, guards, interceptors, `@PreAuthorize`, `@SaCheckPermission`, RBAC tables, tenant/department filters.
3. **Existing UI entry points**: frontend navigation/layout files to recommend where the AI workbench should live (side drawer vs dedicated route vs contextual button).

## Step-by-Step Procedure

### Step 1: Extract Raw Endpoint Inventory

- If an OpenAPI / Swagger JSON file is available, run the bundled zero-dependency scanner first:
  ```bash
  node skills/uyo-legacy-ai-audit/scripts/scan-openapi.mjs <path-to-openapi.json> --format markdown
  ```
  (Use `--format json` if you want structured output to merge with controller-level auth annotations.)
- If no OpenAPI spec exists, run the bundled zero-dependency read-only static route scanner first (supports Spring Boot, Express/NestJS, FastAPI, Go Gin, ASP.NET Core, and Laravel/Symfony as a best-effort heuristic draft):
  ```bash
  node skills/uyo-legacy-ai-audit/scripts/scan-routes.mjs <path-to-backend-src> --format markdown
  ```
  Then manually inspect dynamic routes, XML configs, and global auth filters/interceptors to confirm `method`, `path`, `controller/handler`, `current auth/permission annotation`, `request/response shape`, and `side effects`.

### Step 2: Consolidate into Business Capabilities (Do NOT 1:1 Mirror CRUD)

Review the raw endpoints and propose **business-oriented MCP tools**:
- Merge fragmented lookups (e.g., `GET /orders/{id}` + `GET /orders/{id}/items` + `GET /orders/{id}/logistics`) into one coherent read tool (`order_get_detail`) when an LLM needs the combined context.
- Exclude internal plumbing endpoints (`/health`, `/metrics`, `/internal/*`, raw file upload presign internals, debug endpoints).
- Keep the initial tool catalog focused (recommended **<= 25 tools per domain/role**) to prevent context bloat and tool-selection confusion.

### Step 3: Classify Risk Tiers (`L0`–`L3`) & HITL Confirmation Rules

Read `references/permission-hitl-matrix.md` and assign every proposed tool:
- **Risk tier**: `L0`, `L1`, `L2`, or `L3`
- **Permission code & data scope**: exact RBAC code + row-level isolation (`self` / `department` / `tenant` / `org-wide`)
- **Human confirmation (HITL)**: `none`, `confirm-card` (mandatory for `L2`), or `deny-by-default / dual-approval` (`L3`)
- **PII / secret fields to redact**: phone, email, ID card, bank account, salary, credentials, raw tokens
- **Idempotency & audit requirements**: required for all `L2`/`L3` tools

### Step 4: Estimate Effort & Adaptation Strategy

Classify each tool's implementation effort honestly:
- **S (0.25–0.5d)**: Clean existing read API, thin adapter with OBO auth + pagination cap + redaction.
- **M (0.5–1.5d)**: Requires aggregating 2–3 legacy endpoints, DTO normalization, or adding HITL confirmation token flow.
- **L (1.5–3d)**: Legacy endpoint lacks granular permission check, lacks idempotency key, mixes side effects into GET, or requires backend refactoring before safe AI exposure.
- **Exclude**: Too risky, low AI value, or violates compliance boundaries.

Also estimate shared foundation work separately:
- Shared Adapter base + OBO auth bridge + confirmation token store + audit logger
- MCP Server / Gateway wiring + admin-only Model Provider Configuration module (if the host system has no existing LLM gateway)
- Native-style AI workbench shell (AI-first global dialog with model/thinking/web-search controls + contextual drawer) + HITL confirmation card UI

### Step 5: Produce the Report & Stop at the Human Gate

Render the report strictly following `templates/assessment-report.md`, including:
1. Detected system profile (backend, auth, frontend UI kit)
2. Proposed Tool & Capability Table (with `L0`–`L3`, HITL, permission, effort)
3. Excluded / Denied-by-Default Endpoints (with explicit rationale)
4. **Internal Governance Items Requiring Human Confirmation** (open questions on RBAC, data scope, PII masking, HITL copy, audit retention)
5. Effort Breakdown (Foundation + Per-Module + Total)
6. Explicit **Human Sign-Off Checklist**

**STOP HERE.** Ask the user to review, edit, and confirm the report before running `uyo-mcp-tool-standard`, `uyo-legacy-api-adapter`, or `uyo-native-ai-workbench`.
