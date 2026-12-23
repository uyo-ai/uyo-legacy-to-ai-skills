---
name: uyo-legacy-to-ai
description: >-
  把传统业务系统（ERP/CRM/OA/后台）端到端改造成带权限门禁与原生 UI 风格的 AI 对话工作台。
  End-to-end orchestrator turning legacy APIs into governed MCP tools, adapters, and native AI workbenches.
when_to_use: >-
  用户要求把整个存量业务系统（ERP/CRM/OA/SaaS/管理后台）端到端 AI 化改造、搭建带审批确认的 AI 对话工作台，
  或串联「只读盘点→Tool标准化→中间适配层→原生UI工作台」全流程时触发。建议整套安装（npx skills add uyo-ai/uyo-legacy-to-ai-skills）。
license: MIT
metadata:
  author: uyo
  version: 1.1.0
  display_name: 传统业务系统 AI 化改造总控（uyo）
  display_name_en: Legacy Business System to AI Workbench Orchestrator (uyo)
  description_zh: 由 uyo 打造的传统业务系统（ERP/CRM/OA/SaaS/管理后台）AI 化改造总控 Skill。串联只读接口盘点评估、L0-L3 权限与人工确认门禁、MCP Tool 标准化、非侵入式中间适配层与原生风格 AI 对话工作台（含 UI 预演确认与模型供应商配置）全流程。
  description_en: End-to-end orchestrator by uyo for transforming legacy business systems (ERP/CRM/OA/SaaS/Admin) into governed AI workbenches with mandatory audit sign-off, standardized MCP tools, non-invasive OBO/HITL adapters, and native-style UI with provider configuration.
  examples_zh:
    - "使用 uyo-legacy-to-ai 盘点我们当前项目的订单与库存接口，输出 L0-L3 权限分级与工作量评估表，等我确认后再生成适配层和原生风格 AI 工作台"
    - "把这套传统 ERP 后台改造成带悬浮 AI 入口和模型供应商配置页的 AI 业务系统"
    - "先扫描我们的 openapi.json，评估哪些写接口必须人工确认、哪些高危接口需要默认禁止"
  examples_en:
    - "Use uyo-legacy-to-ai to audit our order APIs, estimate effort and HITL rules, and wait for sign-off before generating adapters and a native AI workbench"
    - "Modernize this admin dashboard with an AI-first home dialog, floating page-reference launcher, and admin-only Model Provider settings"
    - "Scan our openapi.json first to identify which write endpoints require human confirmation and which high-risk endpoints must be denied by default"
---

# Legacy Business System to AI Workbench Orchestrator

Transform an existing business application into a governed, AI-native business workbench without breaking existing business logic, security boundaries, or UI identity.

> **Installation note**: This orchestrator coordinates four companion skills (`uyo-legacy-ai-audit`, `uyo-mcp-tool-standard`, `uyo-legacy-api-adapter`, `uyo-native-ai-workbench`). Install the full suite (`npx skills add uyo-ai/uyo-legacy-to-ai-skills`). Invoke each sibling skill by its **skill name** through the host's native skill loader (falling back to sibling directory `../<skill-name>/SKILL.md` only when present).

## Non-Negotiable Principles

1. **Audit before coding.** Never write MCP tools, adapters, or workbench code until the human reviewer explicitly signs off on the **Assessment & Governance Report** from Phase 1 (including its machine-readable `sign_off` block).
2. **Never bypass existing auth.** Every tool invocation must propagate the active user's identity (On-Behalf-Of / token passthrough) and honor existing RBAC and row-level data scopes (anti-IDOR). Shared super-admin service tokens are forbidden.
3. **Human-in-the-Loop (HITL) on mutations.** Any `L2` write/workflow operation requires both a frontend confirmation card and server-side confirmation token verification. `L3` destructive/batch/financial/privilege operations are denied by default unless explicitly approved with dual approval (`approverId != requesterId`).
4. **Non-invasive adaptation.** Never bloat or rewrite legacy controllers/services for LLM formatting. Isolate all LLM translation, redaction, truncation, confirmation enforcement, and auditing inside an intermediate Adapter layer.
5. **Native UI fidelity.** The AI chat workbench must extract and reuse the host application's existing design tokens, theme variables, and UI component library—never bolt on a visually clashing generic chat widget.

## End-to-End 4-Phase Workflow

Execute phases strictly in order. Do not skip gates.

### Phase 0: Repository Auto-Discovery & Brownfield Detection (Read-Only)

Inspect the target repository before asking questions:
- **Backend stack**: language, web framework (Spring Boot, NestJS/Express, FastAPI, Gin, ASP.NET Core, Laravel, etc.), API spec source (OpenAPI/Swagger JSON, GraphQL, controller annotations, router files).
- **Auth & permission model**: JWT/OAuth/Session/Sa-Token/Spring Security, permission code conventions, tenant/department/owner data-scope mechanism.
- **Frontend stack & UI system**: React/Vue/Angular/Svelte, component library (Ant Design, Element Plus, shadcn/ui, MUI, Arco, custom), CSS variables / Tailwind config / theme tokens.
- **Brownfield AI Infrastructure Check (Incremental Adoption)**: Detect whether the host system already has an existing **Model Provider Configuration page**, **LLM gateway/proxy**, or **existing AI chat/homepage entry**.
  - Classify each detected capability as **`Reuse`** (keep as-is), **`Extend`** (incrementally attach new adapters, `B1`/`B2` business-page floating entry, or HITL/diff/async cards), **`Remediate`** (reuse after fixing security gaps such as plaintext API keys or missing admin RBAC), or **`Build New`** (missing in host).
  - Never duplicate an existing Model Provider module or overwrite an existing AI homepage when brownfield infrastructure already exists. Both mandatory gates (**Gate 1 Audit Sign-Off** and **Phase 4 UI Style Preview**) still apply in brownfield mode.

Summarize what you detected (including the Greenfield vs Brownfield Reuse Matrix) in 5–12 lines and confirm any gaps with the user.

### Phase 1: Inventory, Governance Evaluation & Effort Estimation (`uyo-legacy-ai-audit`)

Invoke the **`uyo-legacy-ai-audit`** skill (fallback: `../uyo-legacy-ai-audit/SKILL.md`):
1. Scan target modules/API definitions using `uyo-legacy-ai-audit`'s bundled `scripts/scan-openapi.mjs` (for OpenAPI JSON) or `scripts/scan-routes.mjs` (for legacy source repos without Swagger).
2. Propose coarse-grained business tools rather than raw 1:1 CRUD mirrors.
3. Classify every candidate into `L0` / `L1` / `L2` / `L3` using `references/permission-hitl-matrix.md`.
4. List every internal policy item requiring human confirmation (permission codes, data scope & anti-IDOR ownership, PII fields to redact, confirmation rules, rate limits, audit sinks).
5. Estimate engineering effort per tool/module (`S` / `M` / `L` / `Exclude`).
6. Output the structured report using `templates/assessment-report.md`, including the machine-readable `sign_off` metadata block.

> **HARD GATE 1 — STOP FOR HUMAN SIGN-OFF**
> Present the Assessment Report and explicitly ask the user to approve or edit:
> - Included vs excluded capabilities
> - Risk tiers & HITL confirmation rules (`L0`–`L3`)
> - Internal permission, data-scope, and PII redaction rules
> - Effort estimate and delivery scope
>
> **Do NOT proceed to Phase 2 until the user explicitly confirms and updates `sign_off.status` to `approved`.**

### Phase 2: Tool Contract Standardization (`uyo-mcp-tool-standard`)

Invoke the **`uyo-mcp-tool-standard`** skill (fallback: `../uyo-mcp-tool-standard/SKILL.md`):
1. Convert the approved scope into a standardized `tool-manifest.json` linked to the signed-off report via `sourceReport: { path, sha256, status }`.
2. Validate the manifest with `uyo-mcp-tool-standard`'s bundled `scripts/validate-manifest.mjs` (using `--require-signoff --strict` when enforcing machine-readable sign-off and schema quality). Fix all violations before generating code.

### Phase 3: Non-Invasive Intermediate Adapter Generation (`uyo-legacy-api-adapter`)

Invoke the **`uyo-legacy-api-adapter`** skill (fallback: `../uyo-legacy-api-adapter/SKILL.md`):
1. Re-confirm any unresolved internal permission, anti-IDOR ownership, or data-scope mapping from Gate 1 before writing adapters.
2. Generate intermediate Adapter classes matching the detected backend stack using the framework-agnostic core templates (`TS / Java / Python / Go / C# / PHP`) and complete all `TODO(guard)` hooks.
3. Wire OBO user context extraction, RBAC/IDOR checks, Stage-3 input validation, PII redaction, output budgets (`maxItems` / `maxBytes`), server-side HITL confirmation token checks (`argsHash` / `lockedArgsHash`), `idempotencyKey`, and audit logging.
4. Register the adapters as MCP tools and generate unit tests covering all security cases in `templates/eval-cases.sample.json`.

### Phase 4: Native-Style AI Chat Workbench (`uyo-native-ai-workbench`)

Invoke the **`uyo-native-ai-workbench`** skill (fallback: `../uyo-native-ai-workbench/SKILL.md`):
1. Extract the host application's design tokens and component primitives.
2. **UI Style Preview Gate (Mandatory):** Generate host-styled visual/interactive previews for **(1) Homepage / Console presets (`H1`/`H2`/`H3`)** and **(2) Business Module Page presets (`B1` Floating AI Entry + Page Context Reference / `B2` Split Drawer / `B3` Inline Action)**, and stop for the user to confirm their preferred style before writing production UI code.
3. Implement the confirmed native-style AI chat workbench (jargon-free business copy, model selector, web search toggle, thinking-level controls, removable page reference chips, session compaction & Kill Switch) plus the admin-only **Model Provider Configuration** page (or reuse/remediate in brownfield mode).
4. Implement tool status cards, structured business result cards, `L2`/`L3` HITL confirmation cards (`confirm_card` / `editable_draft_card` / `diff_confirm_card` / `dual_approval`), and async task progress cards.
5. Verify build, tests, and manifest validation end-to-end.

## Reporting Completion

At completion, provide:
- Link to the signed-off Assessment Report and validated `tool-manifest.json`
- Summary of generated Adapter classes, MCP tool bindings, and workbench UI components
- Exact verification commands run (manifest validation, unit tests, typecheck/build) and any remaining manual integration steps (e.g., SSO/gateway config)
