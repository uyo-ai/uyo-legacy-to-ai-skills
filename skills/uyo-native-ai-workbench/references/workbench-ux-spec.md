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
- **Active Business Capability Pill**: Shows which MCP toolset is currently bound (e.g., `Order MCP · 3 Tools`) alongside the current OBO caller badge.

## 3. Message & Tool Lifecycle States

Every assistant turn involving tools must render clear, calm, non-janky state transitions:

| State | Visual Indicator | User Interaction |
| :--- | :--- | :--- |
| `streaming` | Streaming text + subtle stop button | Can stop generation |
| `tool_running` | Compact status row with host spinner + business label (e.g., "Querying orders...") | Collapsible detail |
| `confirmation_required` | Highlighted **HITL Confirmation Card** using host warning/danger border & surface | Must explicitly click **Confirm** or **Cancel** |
| `tool_succeeded` | Compact success badge + structured business card/table + optional "View in system" link | Can expand raw sanitized payload if permitted |
| `tool_denied` | Clear permission message explaining which RBAC permission or scope blocked the call | No retry loop |
| `tool_error` | Calm error message + `suggestedAction` + optional retry button (only if `retryable: true`) | User decides whether to retry |

## 4. HITL Confirmation Card Requirements (`L2` / `L3`)

A confirmation card MUST include:
1. **Action Title** (clear verb + target, e.g., "Submit Order Approval")
2. **Risk Badge** (`L2 · Confirmation Required` in warning tone; `L3 · High Risk` in danger tone)
3. **Structured Parameter Summary** (key-value grid showing exact values bound to `confirmationToken`, e.g., Order No, Customer, Amount, Reason)
4. **Impact Notice** (one line describing what changes in the system)
5. **Primary Confirm Button & Secondary Cancel Button**
   - Disable both buttons while submitting to prevent duplicate requests.
   - If the token expires before clicking Confirm, disable Confirm and prompt the user to re-run the step to get a fresh preview.

## 5. Protocol Compatibility

- **MCP (Backend)**: Connects the AI orchestrator to your `uyo-legacy-api-adapter` MCP Server over Streamable HTTP (carrying user OBO auth headers).
- **AG-UI / SSE (Frontend ↔ Backend)**: Stream standard lifecycle events (`TEXT_MESSAGE_CONTENT`, `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_RESULT`, `CUSTOM:CONFIRMATION_REQUIRED`) so the frontend remains decoupled from any single LLM vendor or agent runtime.
