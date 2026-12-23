#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const TOOL_NAME_RE = /^[a-z][a-z0-9_]{2,47}$/;
const VALID_TIERS = new Set(['L0', 'L1', 'L2', 'L3']);
const VALID_AUTH_MODES = new Set(['session', 'obo_user']);
const VALID_SCOPES = new Set(['public', 'self', 'department', 'tenant', 'org']);
const VALID_HITL_MODES = new Set([
  'none',
  'confirm_card',
  'editable_draft_card',
  'diff_confirm_card',
  'dual_approval',
]);
const FORBIDDEN_CALLER_PROPS = new Set([
  'currentUserId', 'current_user_id', 'operatorId', 'operator_id',
  'callerUserId', 'caller_user_id', 'authToken', 'auth_token', 'accessToken', 'access_token',
]);
const FORBIDDEN_EDITABLE_FIELDS = new Set([
  ...FORBIDDEN_CALLER_PROPS,
  'tenantId', 'tenant_id', 'userId', 'user_id', 'role', 'roles', 'permissions',
  'confirmationToken', 'approvalRequestId',
]);

export function computeScopeSha256(tools) {
  const canonicalScope = (Array.isArray(tools) ? tools : [])
    .map((t) => ({
      name: String(t?.name ?? ''),
      riskTier: String(t?.riskTier ?? ''),
      legacyEndpoints: Array.isArray(t?.legacyEndpoints) ? [...t.legacyEndpoints].sort() : [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return crypto.createHash('sha256').update(JSON.stringify(canonicalScope)).digest('hex');
}

function parseReportSignOff(reportContent) {
  const blockMatch = /```yaml\s*\nsign_off:\n([\s\S]*?)```/m.exec(reportContent);
  const src = blockMatch ? blockMatch[1] : reportContent;
  const pick = (key) => {
    const m = new RegExp(`^[ \\t]*${key}:\\s*(.+)$`, 'm').exec(src);
    return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
  };
  return {
    status: pick('status'),
    approvedBy: pick('approved_by'),
    approvedAt: pick('approved_at'),
    scopeSha256: pick('scope_sha256'),
  };
}

export function validateToolManifest(manifest, options = {}) {
  const { requireSignOff = false, manifestPath = null } = options;
  const errors = [];
  const warnings = [];

  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: ['Manifest root must be a JSON object'], warnings };
  }
  if (typeof manifest.schemaVersion !== 'string' || !manifest.schemaVersion.trim()) {
    errors.push('Missing required string field: schemaVersion');
  }
  if (typeof manifest.systemName !== 'string' || !manifest.systemName.trim()) {
    errors.push('Missing required string field: systemName');
  }
  if (!Array.isArray(manifest.tools) || manifest.tools.length === 0) {
    errors.push('Manifest must contain a non-empty "tools" array');
    return { valid: false, errors, warnings };
  }
  if (manifest.tools.length > 40) {
    warnings.push(`Tool catalog has ${manifest.tools.length} tools (> 40). Consider grouping by role/domain to avoid LLM tool-selection degradation.`);
  }

  // Machine-readable Gate 1 Sign-Off verification
  const expectedScopeHash = computeScopeSha256(manifest.tools);
  if (requireSignOff || manifest.sourceReport) {
    const sr = manifest.sourceReport;
    if (!sr || typeof sr !== 'object') {
      errors.push('Missing required "sourceReport" sign-off link ({ path, status, sha256 }) under --require-signoff');
    } else {
      if (sr.status !== 'approved') {
        errors.push(`sourceReport.status must be "approved" before code generation (got "${sr.status ?? 'missing'}")`);
      }
      if (typeof sr.sha256 !== 'string' || sr.sha256 !== expectedScopeHash) {
        errors.push(`sourceReport.sha256 mismatch: scope changed after sign-off (expected ${expectedScopeHash}, got ${sr.sha256 ?? 'missing'})`);
      }
      if (typeof sr.path !== 'string' || !sr.path.trim()) {
        errors.push('sourceReport.path must point to the signed-off Assessment Report');
      } else if (manifestPath) {
        const resolvedReport = path.resolve(path.dirname(manifestPath), sr.path);
        if (!fs.existsSync(resolvedReport)) {
          errors.push(`sourceReport.path does not exist: ${sr.path}`);
        } else {
          const signOff = parseReportSignOff(fs.readFileSync(resolvedReport, 'utf8'));
          if (signOff.status !== 'approved') {
            errors.push(`Linked assessment report "${sr.path}" sign_off.status is not "approved" (got "${signOff.status || 'missing'}")`);
          }
          if (signOff.scopeSha256 && signOff.scopeSha256 !== expectedScopeHash) {
            errors.push(`Linked assessment report "${sr.path}" scope_sha256 (${signOff.scopeSha256}) does not match current manifest scope (${expectedScopeHash})`);
          }
        }
      }
    }
  }

  const seenNames = new Set();

  for (let i = 0; i < manifest.tools.length; i += 1) {
    const tool = manifest.tools[i];
    const prefix = `tools[${i}]${tool?.name ? ` (${tool.name})` : ''}`;

    if (!tool || typeof tool !== 'object') {
      errors.push(`${prefix}: tool entry must be an object`);
      continue;
    }

    if (typeof tool.name !== 'string' || !TOOL_NAME_RE.test(tool.name)) {
      errors.push(`${prefix}: invalid tool name (must match ${TOOL_NAME_RE})`);
    } else if (seenNames.has(tool.name)) {
      errors.push(`${prefix}: duplicate tool name "${tool.name}"`);
    } else {
      seenNames.add(tool.name);
    }

    if (typeof tool.description !== 'string' || tool.description.trim().length < 10) {
      errors.push(`${prefix}: description must be a clear string (>= 10 chars)`);
    } else if (tool.description.trim().length > 240) {
      warnings.push(`${prefix}: description length (${tool.description.trim().length}) exceeds recommended 240 chars`);
    }

    if (!Array.isArray(tool.legacyEndpoints) || tool.legacyEndpoints.length === 0) {
      errors.push(`${prefix}: legacyEndpoints must be a non-empty array tracing back to source API(s)`);
    }

    if (!VALID_TIERS.has(tool.riskTier)) {
      errors.push(`${prefix}: riskTier must be one of L0, L1, L2, L3`);
    }

    if (!VALID_AUTH_MODES.has(tool.authMode)) {
      errors.push(`${prefix}: authMode must be "obo_user" or "session" (shared admin tokens are forbidden)`);
    } else if (tool.riskTier !== 'L0' && tool.authMode !== 'obo_user') {
      errors.push(`${prefix}: riskTier ${tool.riskTier} requires authMode "obo_user"`);
    }

    if (!VALID_SCOPES.has(tool.dataScope)) {
      errors.push(`${prefix}: dataScope must be one of public, self, department, tenant, org`);
    }

    if (['L1', 'L2', 'L3'].includes(tool.riskTier)) {
      if (!Array.isArray(tool.requiredPermissions) || tool.requiredPermissions.length === 0) {
        errors.push(`${prefix}: riskTier ${tool.riskTier} must declare non-empty requiredPermissions`);
      }
    }

    const schemaProps = tool.inputSchema?.properties && typeof tool.inputSchema.properties === 'object'
      ? tool.inputSchema.properties
      : null;

    const hitl = tool.hitl;
    if (!hitl || typeof hitl !== 'object' || typeof hitl.required !== 'boolean' || !VALID_HITL_MODES.has(hitl.mode)) {
      errors.push(`${prefix}: hitl must specify { required: boolean, mode: "none" | "confirm_card" | "editable_draft_card" | "diff_confirm_card" | "dual_approval" }`);
    } else {
      if (tool.riskTier === 'L2') {
        if (!hitl.required || hitl.mode === 'none') {
          errors.push(`${prefix}: L2 mutation tool MUST require HITL confirmation (mode: "confirm_card", "editable_draft_card", "diff_confirm_card", or "dual_approval")`);
        }
        if (!Array.isArray(hitl.summaryFields) || hitl.summaryFields.length === 0) {
          errors.push(`${prefix}: L2 tool must declare hitl.summaryFields for the confirmation card`);
        }
      }
      if (Array.isArray(hitl.summaryFields) && schemaProps) {
        for (const sf of hitl.summaryFields) {
          if (typeof sf !== 'string' || !sf.trim()) {
            errors.push(`${prefix}: hitl.summaryFields must contain non-empty field names`);
          } else if (!(sf in schemaProps)) {
            errors.push(`${prefix}: hitl.summaryFields references unknown inputSchema property "${sf}"`);
          }
        }
      }
      if (hitl.mode === 'editable_draft_card') {
        if (!Array.isArray(hitl.editableFields) || hitl.editableFields.length === 0) {
          errors.push(`${prefix}: hitl.mode "editable_draft_card" must declare a non-empty hitl.editableFields allowlist`);
        }
      }
      if (Array.isArray(hitl.editableFields)) {
        if (tool.riskTier === 'L3' && hitl.editableFields.length > 0) {
          errors.push(`${prefix}: L3 high-risk tool MUST NOT declare hitl.editableFields`);
        }
        for (const field of hitl.editableFields) {
          if (typeof field !== 'string' || !field.trim()) {
            errors.push(`${prefix}: hitl.editableFields must contain non-empty field names`);
            continue;
          }
          if (FORBIDDEN_EDITABLE_FIELDS.has(field)) {
            errors.push(`${prefix}: hitl.editableFields must NOT allow editing sensitive/control field "${field}"`);
          }
          if (schemaProps && !(field in schemaProps)) {
            errors.push(`${prefix}: hitl.editableFields references unknown inputSchema property "${field}"`);
          }
        }
      }
      if (tool.riskTier === 'L3') {
        if (!hitl.required || hitl.mode !== 'dual_approval') {
          errors.push(`${prefix}: L3 high-risk tool MUST require hitl.mode = "dual_approval"`);
        }
        if (tool.explicitlyApproved !== true) {
          errors.push(`${prefix}: L3 tool is denied by default unless explicitlyApproved === true after security sign-off`);
        }
      }
    }

    if (['L2', 'L3'].includes(tool.riskTier)) {
      if (tool.auditLog !== true) {
        errors.push(`${prefix}: ${tool.riskTier} tool must enable auditLog: true`);
      }
      if (tool.idempotent !== true) {
        errors.push(`${prefix}: ${tool.riskTier} tool must declare idempotent: true`);
      }
    }

    const budget = tool.outputBudget;
    if (!budget || typeof budget !== 'object' || typeof budget.maxBytes !== 'number' || budget.maxBytes <= 0 || budget.maxBytes > 32768) {
      errors.push(`${prefix}: outputBudget.maxBytes must be a number in (0, 32768]`);
    }
    if (tool.isListQuery === true) {
      if (!budget || typeof budget.maxItems !== 'number' || budget.maxItems <= 0 || budget.maxItems > 50) {
        errors.push(`${prefix}: list tool must enforce outputBudget.maxItems in (0, 50]`);
      }
    }

    const schema = tool.inputSchema;
    if (!schema || typeof schema !== 'object' || schema.type !== 'object') {
      errors.push(`${prefix}: inputSchema must be a JSON Schema with type: "object"`);
    } else {
      if (schema.additionalProperties !== false) {
        errors.push(`${prefix}: inputSchema must set additionalProperties: false`);
      }
      const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
      for (const [propName, propDef] of Object.entries(props)) {
        if (FORBIDDEN_CALLER_PROPS.has(propName)) {
          errors.push(`${prefix}: inputSchema must NOT accept caller identity/token field "${propName}" from LLM`);
        }
        if (propDef && typeof propDef === 'object' && propName !== 'confirmationToken' && propName !== 'idempotencyKey') {
          const desc = typeof propDef.description === 'string' ? propDef.description.trim() : '';
          if (desc.length < 4) {
            warnings.push(`${prefix}: inputSchema property "${propName}" is missing a clear "description" (reduces LLM argument accuracy)`);
          }
          if (/(?:date|time|start_?at|end_?at|from_?date|to_?date|created_?at|updated_?at)/i.test(propName)) {
            const hasFormatHint =
              typeof propDef.format === 'string' ||
              Array.isArray(propDef.examples) ||
              typeof propDef.example === 'string' ||
              /YYYY|ISO|RFC|202\d/i.test(desc);
            if (!hasFormatHint) {
              warnings.push(`${prefix}: date/time property "${propName}" should specify "format" (e.g. "date" or "date-time") or an example format`);
            }
          }
          if (/(?:^|_)(?:status|state|type|priority)(?:$|_)/i.test(propName) && propDef.type === 'string') {
            if (!Array.isArray(propDef.enum) || propDef.enum.length === 0) {
              warnings.push(`${prefix}: status/type property "${propName}" should declare an explicit "enum" list`);
            }
          }
        }
      }
      if (tool.isListQuery === true) {
        if (!('page' in props) || !('pageSize' in props)) {
          errors.push(`${prefix}: list tool (isListQuery: true) must declare "page" and "pageSize" in inputSchema.properties`);
        } else if (typeof props.pageSize?.maximum !== 'number' || props.pageSize.maximum > 50 || props.pageSize.maximum <= 0) {
          errors.push(`${prefix}: list tool "pageSize" must declare maximum in (0, 50]`);
        }
      }
      if (['L2', 'L3'].includes(tool.riskTier)) {
        if (!('confirmationToken' in props)) {
          errors.push(`${prefix}: ${tool.riskTier} tool inputSchema must accept optional "confirmationToken" for server-side HITL verification`);
        }
        if (!('idempotencyKey' in props)) {
          errors.push(`${prefix}: ${tool.riskTier} tool inputSchema must declare "idempotencyKey" to prevent duplicate writes`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    scopeSha256: expectedScopeHash,
    toolCount: manifest.tools.length,
    errors,
    warnings,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node validate-manifest.mjs <tool-manifest.json> [--strict] [--require-signoff]');
    process.exit(args.length === 0 ? 1 : 0);
  }
  const fileArg = args.find((a) => !a.startsWith('-'));
  if (!fileArg) {
    console.error('Missing <tool-manifest.json> path.');
    process.exit(1);
  }
  const strict = args.includes('--strict');
  const requireSignOff = args.includes('--require-signoff');
  const filePath = path.resolve(fileArg);
  const manifest = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const result = validateToolManifest(manifest, { requireSignOff, manifestPath: filePath });

  for (const warn of result.warnings) {
    console.warn(`[WARN]  ${warn}`);
  }
  for (const err of result.errors) {
    console.error(`[ERROR] ${err}`);
  }

  const failed = !result.valid || (strict && result.warnings.length > 0);
  if (failed) {
    console.error(`\nManifest validation FAILED (${result.errors.length} error(s), ${result.warnings.length} warning(s)${strict ? ', --strict' : ''}).`);
    process.exit(1);
  }
  console.log(`Manifest validation PASSED (${result.toolCount} tool(s), ${result.warnings.length} warning(s), scope_sha256=${result.scopeSha256.slice(0, 12)}).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
