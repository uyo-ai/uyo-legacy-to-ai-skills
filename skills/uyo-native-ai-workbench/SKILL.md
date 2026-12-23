---
name: uyo-native-ai-workbench
version: 1.0.0
display_name: 原生风格 AI 工作台与模型供应商配置（uyo）
display_name_en: Native-Style AI Workbench & Provider Settings (uyo)
description: Designs and implements a native-style AI chat workbench (AI-first centerpiece dialog with model selector, web search toggle, and thinking-level controls; homepage console fusion; global Cmd+K trigger; contextual side drawer) plus an admin-only Model Provider Configuration page—strictly inheriting the host business system's UI design tokens and component library. Includes tool execution status cards, structured business result cards, and L2/L3 Human-in-the-Loop (HITL) confirmation dialogs wired to MCP / AG-UI protocols. Authored by uyo. Use when building a native-style AI chat workbench or model provider settings page inside an existing admin/SaaS/ERP/CRM frontend (符合当前系统 UI 风格的 AI 对话工作台、模型切换、联网开关、思考等级、模型供应商配置页面、工具调用状态卡片、人工确认弹窗).
description_zh: 贴合当前业务系统 UI 风格的 AI 对话工作台与模型供应商配置 Skill。先提取宿主 Design Tokens 并生成首页（H1-H3）与业务页（B1 悬浮入口引用当前页/B2 分屏抽屉）风格示例图供确认，再生成支持选模型、思考等级、联网 DLP 开关与 L2/L3 人工确认卡片的原生前端及管理员模型供应商配置页。
description_en: Designs and builds a native-style AI chat workbench inheriting host UI design tokens—enforcing a UI Style Preview Gate for Homepage and Business Module presets (floating page-ref launcher & split drawer), runtime composer controls, HITL cards, and an admin-only Model Provider Configuration page.
author: uyo
license: MIT
examples_zh:
  - "先提取当前 Ant Design 项目的主题 Token，生成首页 AI 对话页和业务页悬浮入口的风格示例图让我确认"
  - "按照确认后的风格实现原生 AI 对话工作台（支持切模型、思考等级、联网 DLP 开关）和管理员模型供应商配置页"
examples_en:
  - "Extract our host design tokens and generate Homepage and Business Module UI preview mockups before coding"
  - "Build a native-style AI workbench with model/thinking/web-search controls, floating page-reference launcher, and Model Provider settings"
metadata:
  author: uyo
---

# Native-Style AI Chat Workbench (`uyo-native-ai-workbench`)

Build an embedded AI chat workbench that looks, feels, and behaves like a first-party module of the existing business application—not a bolted-on generic chatbot.

## Core Design Rule

**Inherit first, invent last.** Before writing a single JSX/Vue/Svelte component, audit and extract the host application's design system using `references/ui-extraction-checklist.md`.

## Step-by-Step Procedure

### Step 1: Extract Host UI Design System (Mandatory)

Inspect the host frontend repository and document a brief **UI Inheritance Map**:
1. **Framework & component library**: e.g., React + Ant Design / shadcn/ui / MUI, Vue 3 + Element Plus / Arco / Naive UI, Angular + NG-ZORRO.
2. **Design tokens**: primary/accent colors, surface backgrounds, borders, text hierarchy (`primary`/`secondary`/`muted`), semantic status colors (`success`/`warning`/`danger`/`info`), border radii, font family & scale, spacing rhythm, elevation/shadows.
3. **Dark/light theme & i18n**: how theme switching (`data-theme`, `.dark`, CSS variables, ConfigProvider) and translations (`i18n`, `useTranslation`, `$t`) work in the host app.
4. **Navigation, global shell & Brownfield AI inventory**: catalog existing homepage/dashboard layout, representative business module pages, AND any existing AI chat UI or Model Provider settings module. If brownfield AI modules exist, plan **incremental adoption** (`Reuse` / `Extend` / `Remediate`) rather than rebuilding them from scratch.

### Step 2: Generate Host-Styled UI Previews & Stop for Style Confirmation (Mandatory Gate)

Before implementing production frontend code, generate **visual/interactive preview mockups** (e.g., standalone HTML previews using the extracted host CSS variables/tokens) so the user can visually confirm the design language and choose their preferred preset for **both surfaces** (in brownfield repos where an AI homepage already exists, preview only the incremental surfaces such as `B1`/`B2` business-page floating launchers and new HITL/diff/async cards):

1. **Homepage / Console Preset (首页风格确认)** — present 2–3 host-styled options for the user to pick:
   - **Preset H1 (AI-First Global Centerpiece)**: Main AI chat dialog presented directly on the homepage (with Model Selector, Thinking Level, Web Search toggle, MCP tools) + compact live business snapshot strip.
   - **Preset H2 (Hybrid Dashboard Fusion)**: Traditional KPIs, pending tasks & charts preserved, with an inline AI command bar at the top.
   - **Preset H3 (Minimal Legacy Home + Global Floating Trigger)**: Keep the original homepage untouched; add only a global header `Cmd/Ctrl+K` or floating AI entry.
2. **Business Module Page Preset (对应业务模块页风格确认)** — present 2–3 host-styled options for the user to pick:
   - **Preset B1 (Floating AI Entry + Current Page Reference — Recommended Default)**: Keep the business page full-width and unobstructed; display a host-styled floating AI trigger in the corner. Clicking it opens the AI dialog pre-attached with a **removable Page Context Reference chip** (e.g., `📎 Sales Orders · ORD-20260410-0088`) so the user can directly ask about or act on the current page/record.
   - **Preset B2 (Contextual Side-Drawer / Split Pane)**: Right-side collapsible panel alongside dense tables or forms.
   - **Preset B3 (Inline Row / Detail Action)**: Contextual "Ask AI" button on specific rows or detail headers that opens the AI dialog pre-seeded with that entity.

> **UI STYLE GATE — STOP FOR USER CONFIRMATION**
> Present the host-styled preview mockups for **(1) Homepage** and **(2) Business Module Page** (plus the Admin Model Provider Configuration layout) and wait for the user to confirm the visual fidelity and chosen presets before writing production frontend code.

### Step 3: Implement Confirmed Workbench Shell Using Host Primitives

- Follow `references/workbench-ux-spec.md` strictly:
  - Reuse host components for buttons, inputs, tags/badges, drawers/modals, tables, charts/KPI wrappers, empty states, loading spinners, and toast notifications.
  - Bind colors exclusively through the host app's CSS variables / theme tokens—never hardcode foreign palettes.
  - When integrating into a **Homepage / Console Dashboard**, keep legacy KPIs, pending-task queues, and charts intact; embed a compact native AI command bar + briefing card that expands cleanly inline or opens the workbench drawer without layout jank.
  - When implementing **Floating AI Entry + Current Page Reference (Preset B1)**, display an explicit, removable **Page Reference Chip** inside the composer showing the referenced route/module/entity (e.g., `📎 Sales Orders · ORD-20260410-0088`) and pass it strictly as a non-authoritative UI hint—never pass caller identity or permissions from the frontend.
  - Render a clean **Composer Control Toolbar** inside the chat input box (Model Selector synced from enabled providers, Thinking/Reasoning Level `off/low/medium/high`, Web Search toggle respecting org DLP policy, and a plain-business capability pill—never exposing internal jargon like `MCP`, `OBO`, `L2`, or `Schema` to business users).
  - Preserve host keyboard shortcuts, scroll behavior, and responsive breakpoints.

### Step 4: Implement or Reuse Model Provider Configuration Page (Admin-Only)

Follow `references/provider-settings-spec.md`:
- **Brownfield check first**: if the host system already has a Model Provider management module, reuse it and run the security remediation checklist (admin RBAC, write-only encrypted keys, SSRF guard, Web Search DLP toggle, OpenAI-compatible HTTP 400 fallback) instead of building a duplicate settings page.
- Otherwise, build a native-style **AI Model Providers** settings page protected by admin RBAC (e.g., `ai:provider:manage`) and excluded from LLM tool exposure.
- Support standard & OpenAI-compatible private providers (vLLM, Ollama, LiteLLM, DeepSeek, Qwen, OpenAI, Anthropic, Gemini) with Base URL, write-only encrypted API Key (masked display only), **Test Connection** latency check, per-model capability badges (`Tool Calling`, `Thinking`, `Web Search`), graceful HTTP 400 fallback when a gateway rejects `thinking`/`web_search`, and enterprise runtime guardrails (Web Search DLP toggle, default thinking level, token quota).
- Ensure changes on the provider configuration page dynamically control which models, thinking levels, and web-search options appear in the AI chat composer.

### Step 5: Implement Tool Execution, HITL Confirmation & Async Task Cards

Wire the workbench to the backend streaming protocol (SSE / AG-UI / MCP bridge), keep all end-user copy free of internal engineering jargon (move technical trace/tool details into an admin-only collapsible diagnostics drawer), and render four structured message card types:
1. **Tool Running / Completed Card**: shows business-friendly action label (never raw internal function names alone), duration, and status badge (`running` / `success` / `denied` / `error`).
2. **Structured Business Result Card**: renders list/detail payloads cleanly (compact host table or key-value descriptions) with explicit truncation notice when `truncated === true` and deep links back to the native business detail page when applicable.
3. **Human-in-the-Loop (HITL) Confirmation Cards (`confirm_card` / `editable_draft_card` / `diff_confirm_card` / `dual_approval`)**:
   - Triggered automatically when an adapter returns `code: "CONFIRMATION_REQUIRED"` with `confirmationRequest`.
   - Displays: plain business badge (`待确认` / `需双人复核`), action title, projected & PII-masked summary (or `Old -> New` diff table for `diff_confirm_card`, or host form inputs strictly limited to `hitl.editableFields` for `editable_draft_card`), impact note, expiration countdown, and explicit **Confirm** / **Cancel** buttons.
   - On **Confirm**: sends `confirmationToken` (and any allowed `editableFields` edits directly to the controlled submission endpoint—never bouncing edits back through the LLM); disables button immediately to prevent double submission; transitions card cleanly to `Confirmed` → `Succeeded` / `Failed`.
   - On **Cancel**: notifies the conversation that the user declined the action without mutating state.
4. **Async Long-Running Task Card**: for slow batch/report jobs, displays queued/running progress, allows cooperative cancellation, and provides an OBO-authenticated Download/View Result button upon completion.

### Step 6: Session Lifecycle, Kill Switch & Security Verification

Follow `references/session-lifecycle-and-killswitch.md` and verify before finishing:
- Conversation persistence stores only PII-redacted tool results (never raw unredacted payloads, `oboToken`, or active `confirmationToken` secrets) and enforces per-user/tenant ownership.
- Multi-turn context compaction collapses old `tool_result` JSON bodies while preserving referenced business entity IDs.
- An admin-only server-side **Kill Switch** can toggle `read_only_safe` (instantly blocking all `L2`/`L3` writes) or `disabled` (falling back to Zero-LLM direct `L1` exact-ID lookup).
- Workbench requests automatically carry the host app's existing user auth (cookie / `Authorization` header / interceptor).
- Provider API keys are never exposed in plaintext in API responses, browser state, or logs, and provider management endpoints enforce admin RBAC.
- Switching light/dark mode updates both the AI workbench and the Model Provider Configuration page cleanly with zero hardcoded light-only or dark-only hex colors.
- Changing model / thinking level / web search toggles respects server-side policy and model capability metadata.
- Declining or letting an `L2` confirmation card expire performs zero backend mutations.
- Build, lint, typecheck, and component tests pass.
