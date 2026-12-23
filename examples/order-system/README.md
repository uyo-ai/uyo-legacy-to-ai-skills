# End-to-End Example: Order Management System

This folder demonstrates all four phases of `uyo-legacy-to-ai-skills` on a concrete legacy Order Management API.

![AI-First Global Chat Workbench Preview](../../docs/assets/global-ai-workbench.png)

![Floating AI Launcher with Page Context Reference Preview](../../docs/assets/business-floating-ai.png)

![Model Provider Configuration Preview](../../docs/assets/provider-settings-preview.png)

## Included Artifacts

1. **Input Legacy Spec** — [`openapi.sample.json`](./openapi.sample.json) (8 legacy endpoints across `L0`–`L3` and internal health checks)
2. **Phase 1 Audit & Sign-Off Report** — [`assessment-report.md`](./assessment-report.md)
3. **Phase 2 Validated Tool Manifest** — [`tool-manifest.sample.json`](./tool-manifest.sample.json)
4. **Phase 3 Runnable Adapter CLI Demo & Eval Baseline** — [`adapter-demo.mjs`](./adapter-demo.mjs) and stack-agnostic security regression template [`eval-cases.sample.json`](../../skills/uyo-legacy-api-adapter/templates/eval-cases.sample.json)
5. **Phase 4 Interactive Native-Style Workbench Demo** — [`workbench-demo.html`](./workbench-demo.html)

## Try It Locally (Zero Dependencies)

```bash
# 1. Phase 1: Scan the legacy OpenAPI spec (or use scan-routes.mjs when no OpenAPI exists)
node skills/uyo-legacy-ai-audit/scripts/scan-openapi.mjs examples/order-system/openapi.sample.json
node skills/uyo-legacy-ai-audit/scripts/scan-routes.mjs <path-to-legacy-backend-src>

# 2. Phase 2: Validate the standardized MCP tool manifest
npm run validate:examples

# 3. Phase 3: Run the 8-stage Adapter CLI demo & 13-case executable security regression suite
npm run demo
npm run eval

# 4. Phase 4: Open the interactive Native-Style AI Workbench demo in your browser
open examples/order-system/workbench-demo.html
```

In [`workbench-demo.html`](./workbench-demo.html), try:
- Switching the top-right **Host UI Theme** (`Ant Design` / `Element Plus` / `Enterprise Dark`) to see the AI workbench adapt automatically to host design tokens.
- Clicking **Confirm & Execute** on the `L2` HITL card to watch the legacy order table update live and emit a structured audit entry.
- Clicking **修改发运配置 (Diff 可编辑确认卡)** to test `diff_confirm_card` (locked `orderNo` + whitelisted editable fields committed directly without bouncing back to the LLM) and **生成月度对账报表 (异步进度卡)** to test cooperative cancellation & OBO download.
- Clicking **批量退款测试 (安全拦截)** to see the default `L3` guardrail block destructive/financial batch operations.
