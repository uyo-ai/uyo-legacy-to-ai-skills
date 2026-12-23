---
name: uyo-mcp-tool-standard
description: >-
  将审批通过的业务接口收敛为标准化 MCP Tool Manifest，并用零依赖脚本校验权限、HITL、分页、幂等与 Schema 质量。
  Standardize MCP tool contracts and validate manifests against security & schema policies.
when_to_use: >-
  默认由总控 uyo-legacy-to-ai 在 Phase 2 编排调用；当用户明确要求设计/审查 MCP tool-manifest.json、
  校验 HITL/OBO/Schema 合规性或合并碎片 CRUD 接口为业务工具时独立触发。
license: MIT
metadata:
  author: uyo
  version: 1.1.0
  display_name: 业务 MCP Tool 标准化与清单校验（uyo）
  display_name_en: Business MCP Tool Standard & Validator (uyo)
  description_zh: 业务系统 MCP Tool 标准化规范与合规校验 Skill。定义粗粒度业务工具聚合原则、命名与严格 JSON Schema、分页与输出截断预算、幂等键、可自恢复错误码及两阶段人工确认协议，内置零依赖 Manifest 自动校验脚本。
  description_en: Standardization rules and zero-dependency manifest validator for exposing legacy business APIs as coarse-grained, LLM-safe MCP tools with strict schemas, output budgets, idempotency, recoverable errors, and HITL governance metadata.
  examples_zh:
    - "把已签字的接口改造范围收敛为标准化 tool-manifest.json，并用脚本校验是否违反安全红线"
    - "检查我这份 MCP tool manifest 是否存在未加人工确认的写操作或身份伪造入参"
  examples_en:
    - "Convert our approved API scope into a standardized tool-manifest.json and validate it against HITL and OBO rules"
    - "Review this MCP tool manifest for CRUD sprawl, missing pagination caps, or unsafe L2/L3 mutations"
---

# Business MCP Tool Standardization

Design and validate a production-grade `tool-manifest.json` from the human-approved scope produced by `uyo-legacy-ai-audit`.

## Prerequisites

- Confirm that the user has signed off on the `uyo-legacy-ai-audit` Assessment Report (`sign_off.status: approved`).
- Read `references/tool-design-rules.md` (relative to this `SKILL.md`) before designing any tool schema.

## Workflow

### Step 1: Shape Business-Level Tools

For every approved capability:
1. Assign a snake_case tool name following `<domain>_<verb>_<object>` (e.g., `order_list`, `order_get_detail`, `order_submit_approval`), max 48 characters.
2. Write a crisp `description` (`<= 240` chars) specifying:
   - What business question or action the tool handles
   - When NOT to use it (disambiguation from sibling tools)
   - Side effects and confirmation behavior if `L2`/`L3`
3. Define strict `inputSchema` (JSON Schema draft-07 / 2020-12):
   - Use `additionalProperties: false`
   - Provide a clear `description` on every business property, `format`/examples on date/time properties, and `enum` on status/type properties.
   - Never accept caller identity fields (`currentUserId`, `operatorId`, `authToken`, etc.) from the LLM—always inject caller identity from verified OBO auth context.
   - Require `page` and `pageSize` (with `maximum <= 50`) on every `isListQuery: true` tool.
   - Require `idempotencyKey` and optional `confirmationToken` on every `L2`/`L3` mutation tool.
4. Set governance metadata on every tool entry:
   - `riskTier`: `"L0" | "L1" | "L2" | "L3"`
   - `authMode`: `"obo_user"` (required for `L1`/`L2`/`L3`; `"session"` or `"obo_user"` for `L0`)
   - `requiredPermissions`: non-empty string array for `L1`/`L2`/`L3`
   - `dataScope`: `"public" | "self" | "department" | "tenant" | "org"`
   - `hitl`: `{ "required": boolean, "mode": "none" | "confirm_card" | "editable_draft_card" | "diff_confirm_card" | "dual_approval", "summaryFields": string[], "editableFields"?: string[] }`
     - Every entry in `summaryFields` and `editableFields` must exist in `inputSchema.properties`.
     - Use `editable_draft_card` (requires non-empty `editableFields` allowlist) when users fine-tune draft/form fields before direct controlled commit.
     - Use `diff_confirm_card` when updating existing records so users inspect `old -> new` field diffs.
     - `L3` high-risk tools MUST remain `dual_approval` and MUST NOT declare `editableFields`.
   - `outputBudget`: `{ "maxItems": number, "maxBytes": number }` (list tools `maxItems <= 50`, all tools `maxBytes <= 32768`)
   - `piiRedactionFields`: array of field names to mask/strip
   - `auditLog`: `true` (mandatory for `L2`/`L3`, recommended for `L1`)
   - `idempotent`: `true` for `L2`/`L3` writes
5. Link the signed-off assessment report at the manifest root via `sourceReport: { "path": "...", "sha256": "...", "status": "approved" }` when enforcing machine-readable sign-off.

### Step 2: Validate the Manifest (Mandatory)

Run the bundled zero-dependency validator in `scripts/validate-manifest.mjs` next to **this `SKILL.md`** (if the script path is unavailable in your host runtime, manually verify every checklist rule above):

```bash
node <skill-dir>/scripts/validate-manifest.mjs <path-to-tool-manifest.json>
# Optional strict CI & machine-readable sign-off gate:
node <skill-dir>/scripts/validate-manifest.mjs <path-to-tool-manifest.json> --strict --require-signoff
```

**Do NOT proceed to `uyo-legacy-api-adapter` until `validate-manifest.mjs` exits with code `0` and zero errors.**
