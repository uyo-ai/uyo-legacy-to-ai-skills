# Native AI Workbench UX & Interaction Specification

## 1. Preset Integration Surfaces & Mandatory Preview Confirmation

Before writing production frontend code, generate host-styled visual/interactive previews so the user confirms their preferred style for **(1) Homepage / Console** and **(2) Business Module Pages**.

### 1.1 Homepage / Console Presets (首页预置方案)

| Preset | Layout Pattern | Best For |
| :--- | :--- | :--- |
| **H1. AI-First Centerpiece Workbench (AI 主对话首页)** | Centered native AI chat dialog presented directly as the primary surface—with Model Selector, Thinking Level, Web Search toggle, MCP tools, and a compact synced business KPI strip | Teams adopting AI as the primary daily entry point |
| **H2. Hybrid Dashboard Fusion (看板+AI 指令栏融合)** | Preserves traditional KPI cards, pending queues & charts, embedding an inline native AI command bar at the top that expands on submit | Operations/executive consoles where legacy charts must remain primary |
| **H3. Unchanged Legacy Home + Global Floating Trigger** | Zero change to existing homepage layout; adds only a global header `Cmd/Ctrl+K` or floating AI launcher | Conservative rollouts prioritizing zero disruption |

### 1.2 Business Module Page Presets (业务模块页预置方案)

| Preset | Layout Pattern | Best For |
| :--- | :--- | :--- |
| **B1. Floating AI Entry + Page Context Reference (悬浮入口 + 引用当前业务页 — 默认推荐)** | Keeps the legacy business page full-width and unobstructed; places a host-styled floating AI launcher in the bottom-right corner. Clicking it opens the AI dialog pre-attached with a **removable Page Reference Chip** (e.g., `📎 Sales Orders · ORD-20260410-0088`) so users can directly query or act on the current view/record | Almost all ERP/CRM/OA list & detail pages—cleanest non-invasive UX |
| **B2. Contextual Split-Pane / Side Drawer (右侧伴随分屏抽屉)** | Collapsible right-side panel alongside dense tables or approval queues, auto-refreshing the table after confirmed `L2` mutations | High-frequency operators processing batches alongside tables |
| **B3. Inline Row / Detail Context Action (行内/详情快捷入口)** | Contextual "Ask AI" button on table rows or detail headers that opens the AI dialog pre-seeded with that entity | Targeted assistance on complex single-record pages |

### 1.3 Safe Page Context Reference Rule (页面引用安全边界)

When a floating AI launcher or global `Cmd/Ctrl+K` workbench references the active business page (e.g., `{ route: "/orders", module: "sales_orders", selectedEntityId: "ORD-20260410-0088", activeFilters: { status: "pending_approval" } }`):
- Render a visible, removable **Page Reference Chip** inside the composer (e.g., `📎 引用当前页：Sales Orders · ORD-20260410-0088 [×]`) so the user has full transparency and control over what is referenced.
- Treat page context strictly as a **non-authoritative convenience hint** to help the LLM pick tools and pre-fill business IDs.
- **NEVER** pass `userId`, `tenantId`, `role`, or `permissions` from frontend page context; the `uyo-legacy-api-adapter` backend MUST derive identity and permissions exclusively from the verified OBO auth session.

## 2. Composer Controls & Reasoning Display

The primary AI chat composer MUST expose clear, host-styled runtime controls synchronized with the admin **Model Provider Configuration** page (`references/provider-settings-spec.md`):
- **Model Selector**: Shows only enabled models (with subtle tags such as `Private`, `Reasoning`, `Tools`); warns cleanly if a selected model does not support tool calling.
- **Thinking / Reasoning Level** (`Off` / `Low` / `Medium` / `High`): Shown when the active model supports reasoning; renders a calm collapsible **"Thinking Process (深度思考)"** accordion above the final answer/tool call when enabled.
- **Web Search Toggle** (`联网搜索`): Defaults to `Off` in enterprise business systems; displays a clear indicator when enabled or when locked by enterprise DLP policy (e.g., disabled for internal PII queries).
- **Active Business Capability Pill**: Shows which business capability set is currently active using plain business wording (e.g., `订单助手 · 3 项业务能力` / `Order Assistant · 3 Capabilities`), never internal protocol jargon.

### 2.1 Business-Copy No-Jargon Guardrail (业务文案去技术词护栏)

Strictly separate **End-User Business Copy** from **Admin Diagnostics**:
- **End-user visible surfaces** (composer pills, status rows, confirmation cards, error alerts, empty states) MUST use domain business language and **MUST NOT** expose internal engineering terms such as `MCP`, `OBO`, `L0/L1/L2/L3`, `HITL`, `JSON`, `Schema`, `confirmationToken`, `argsHash`, or raw HTTP status codes.
  - Good: `待确认操作` / `需要他人复核` / `订单助手 · 3 项能力` / `当前账号无此操作权限`
  - Bad: `Order MCP · 3 Tools` / `L2 · Confirmation Required` / `OBO PERMISSION_DENIED` / `JSON Schema validation failed`
- **Admin / Developer Diagnostics Drawer (Collapsible, Permission-Gated)**: Technical metadata (`traceId`, tool name, `riskTier`, latency, sanitized payload) may appear only inside an optional collapsed "诊断详情 / Diagnostics" accordion restricted to admin/developer roles.
- **Graceful Model Capability Fallback Notice**: When a configured OpenAI-compatible gateway rejects `thinking` or `web_search` (HTTP 400) and falls back automatically, show a subtle plain-language notice (e.g., `当前模型暂不支持深度思考，已自动切换标准模式回答`) without exposing raw gateway error payloads.

## 3. Message & Tool Lifecycle States

Every assistant turn involving tools must render clear, calm, non-janky state transitions:

| State | Visual Indicator | User Interaction |
| :--- | :--- | :--- |
| `streaming` | Streaming text + subtle stop button | Can stop generation |
| `tool_running` | Compact status row with host spinner + business label (e.g., "正在查询订单..." / "Querying orders...") | Collapsible detail |
| `confirmation_required` | Highlighted **Action Confirmation Card** (`confirm_card` / `editable_draft_card` / `diff_confirm_card` / `dual_approval`) using host warning/danger border & surface | Must explicitly review/edit allowed fields and click **Confirm** or **Cancel** |
| `async_task_running` | **Async Task Progress Card** with live progress bar/stage, elapsed time, and Cancel button | Can cancel in-flight job or continue chatting; transitions to Download/View Result on completion |
| `tool_succeeded` | Compact success badge + structured business card/table + optional "View in system" link | Can open native detail page (admin can expand sanitized diagnostics) |
| `tool_denied` | Clear business-friendly permission message explaining what authorization is missing | No retry loop |
| `tool_error` | Calm error message + plain-language next step + optional retry button (only if `retryable: true`) | User decides whether to retry |

## 4. HITL Confirmation & Async Task Card Specifications

### 4.1 Immutable Action Confirmation Card (`confirm_card` / `dual_approval`)
A confirmation card MUST include:
1. **Action Title** (clear business verb + target, e.g., `提交订单审批` / `Submit Order Approval`)
2. **Attention Badge** (business wording: `待确认` / `Confirmation Required` in warning tone; `需双人复核` / `Dual Approval Required` in danger tone)
3. **Structured Parameter Summary** (key-value grid showing only projected `summaryFields` with PII already masked server-side)
4. **Impact Notice** (one plain sentence describing what changes in the system)
5. **Primary Confirm Button & Secondary Cancel Button**
   - Disable both buttons while submitting to prevent duplicate requests.
   - If the token expires before clicking Confirm, disable Confirm and prompt the user to re-run the step to get a fresh preview.

### 4.2 Editable Draft Card (`editable_draft_card`)
For creating drafts, multi-field forms, or editable business rules where users refine AI-proposed values before submission:
1. Render **non-editable locked fields** as read-only summary rows and **only `hitl.editableFields`** as native host form inputs (with client-side bounds matching the tool's schema).
2. Clicking **Confirm & Save** submits the edited payload + `confirmationToken` **directly to the controlled backend confirmation endpoint** (never bouncing user edits back through the LLM).
3. Show inline validation errors from the server directly on the card if edited values violate business constraints.

### 4.3 Diff Confirmation Card (`diff_confirm_card`)
For updating existing records or multi-field configurations:
1. Display a structured **Old Value → New Value** comparison table highlighting only changed fields (with PII masked).
2. When field-level partial selection is supported by the tool, allow checkboxes only for fields inside `hitl.editableFields`.
3. Require explicit **Apply Changes** / **Cancel** action backed by the single-use `confirmationToken`.

### 4.4 Async Long-Running Task Card (`async_task`)
For batch reports, exports (approved), reconciliation jobs, or slow backend workflows (> 5s):
1. **Submitted State**: Show task name, server-assigned `taskId` (in subtle metadata), and initial queued status.
2. **Progress Polling / SSE State**: Poll or stream status (`queued` → `running` with percentage/step label → `succeeded` / `failed` / `cancelled`) without blocking the chat thread.
3. **Cancellation**: Provide a **Cancel Task** button when the backend supports cooperative cancellation.
4. **Completion**: Show result summary + authenticated **Download / View Report** action (using the caller's OBO session, never unauthenticated public URLs).

## 5. Protocol Compatibility

- **MCP (Backend)**: Connects the AI orchestrator to your `uyo-legacy-api-adapter` MCP Server over Streamable HTTP (carrying user OBO auth headers).
- **AG-UI / SSE (Frontend ↔ Backend)**: Stream standard lifecycle events (`TEXT_MESSAGE_CONTENT`, `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_RESULT`, `CUSTOM:CONFIRMATION_REQUIRED`) so the frontend remains decoupled from any single LLM vendor or agent runtime.
