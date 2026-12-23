---
name: uyo-mcp-tool-standard
version: 1.0.0
display_name: 业务 MCP Tool 标准化与清单校验（uyo）
display_name_en: Business MCP Tool Standard & Validator (uyo)
description: Standardization rules and manifest validator by uyo for exposing legacy business APIs as clean, LLM-safe MCP tools. Enforces coarse-grained business tool design, strict naming and JSON Schema, pagination and output truncation budgets, idempotency keys, structured recoverable error responses, HITL flags, and audit metadata. Use when defining MCP tools from existing business APIs, authoring tool manifests, or reviewing tool schemas for production safety (MCP Tool 标准化规范、业务工具设计、入参出参 Schema、分页截断、错误码与 Manifest 合规校验).
description_zh: 业务系统 MCP Tool 标准化规范与合规校验 Skill。定义粗粒度业务工具聚合原则、命名与严格 JSON Schema、分页与输出截断预算、幂等键、可自恢复错误码及两阶段人工确认协议，内置零依赖 Manifest 自动校验脚本。
description_en: Standardization rules and zero-dependency manifest validator for exposing legacy business APIs as coarse-grained, LLM-safe MCP tools with strict schemas, output budgets, idempotency, recoverable errors, and HITL governance metadata.
author: uyo
license: MIT
examples_zh:
  - "把已签字的接口改造范围收敛为标准化 tool-manifest.json，并用脚本校验是否违反安全红线"
  - "检查我这份 MCP tool manifest 是否存在未加人工确认的写操作或身份伪造入参"
examples_en:
  - "Convert our approved API scope into a standardized tool-manifest.json and validate it against HITL and OBO rules"
  - "Review this MCP tool manifest for CRUD sprawl, missing pagination caps, or unsafe L2/L3 mutations"
metadata:
  author: uyo
---

# Business MCP Tool Standardization

Design and validate a production-grade `tool-manifest.json` from the human-approved scope produced by `uyo-legacy-ai-audit`.

## Prerequisites

- Confirm that the user has signed off on the `uyo-legacy-ai-audit` Assessment Report.
- Read `references/tool-design-rules.md` before designing any tool schema.

## Workflow

### Step 1: Shape Business-Level Tools

For every approved capability:
1. Assign a snake_case tool name following `<domain>_<verb>_<object>` (e.g., `order_list`, `order_get_detail`, `order_submit_approval`), max 48 characters.
2. Write a crisp 1–2 sentence `description` specifying:
   - What business question or action the tool handles
   - When NOT to use it (disambiguation from sibling tools)
   - Side effects and confirmation behavior if `L2`/`L3`
3. Define strict `inputSchema` (JSON Schema draft-07 / 2020-12):
   - Use `additionalProperties: false`
   - Never accept caller identity fields (`userId`, `operatorId`, `tenantId`, `role`) from the LLM unless explicitly querying another entity with RBAC verification—always inject caller identity from verified auth context.
   - Require `page` and `pageSize` (with `maximum: 50`, `default: 20`) on every list/search tool.
   - Require `idempotencyKey` (or let the adapter derive/require one) and accept `confirmationToken` on every `L2`/`L3` mutation tool.
4. Set governance metadata on every tool entry:
   - `riskTier`: `"L0" | "L1" | "L2" | "L3"`
   - `authMode`: `"obo_user"` (required for `L1`/`L2`/`L3`; `"session"` or `"obo_user"` for `L0`)
   - `requiredPermissions`: non-empty string array for `L1`/`L2`/`L3`
   - `dataScope`: `"public" | "self" | "department" | "tenant" | "org"`
   - `hitl`: `{ "required": boolean, "mode": "none" | "confirm_card" | "editable_draft_card" | "diff_confirm_card" | "dual_approval", "summaryFields": string[], "editableFields"?: string[] }`
     - Use `editable_draft_card` (requires explicit non-empty `editableFields` allowlist) when users need to fine-tune draft/form fields before submitting directly to a controlled backend endpoint.
     - Use `diff_confirm_card` when modifying existing records so users inspect exact `old -> new` field changes before confirming.
     - `L3` high-risk tools MUST remain `dual_approval` and cannot downgrade to `editable_draft_card`.
   - `outputBudget`: `{ "maxItems": number, "maxBytes": number }` (list tools `maxItems <= 50`, all tools `maxBytes <= 32768`)
   - `piiRedactionFields`: array of field names to mask/strip
   - `auditLog`: `true` (mandatory for all `L2`/`L3`, recommended for `L1`)
   - `idempotent`: `true` for `L2`/`L3` writes

### Step 2: Validate the Manifest (Mandatory)

Run the bundled zero-dependency validator on your generated manifest:

```bash
node skills/uyo-mcp-tool-standard/scripts/validate-manifest.mjs <path-to-tool-manifest.json>
```

**Do NOT proceed to `uyo-legacy-api-adapter` until `validate-manifest.mjs` exits with code `0` and zero errors.**
