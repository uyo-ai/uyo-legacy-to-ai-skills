import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  formatMarkdownReport,
  scanOpenApiSpec,
} from '../skills/uyo-legacy-ai-audit/scripts/scan-openapi.mjs';
import {
  validateToolManifest,
} from '../skills/uyo-mcp-tool-standard/scripts/validate-manifest.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('scan-openapi classifies sample OpenAPI endpoints into L0, L1, L2, L3, and EXCLUDE', () => {
  const spec = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'examples/order-system/openapi.sample.json'), 'utf8'),
  );
  const result = scanOpenApiSpec(spec);

  assert.equal(result.summary.totalEndpoints, 8);
  assert.deepEqual(result.summary.byTier, {
    L0: 1,
    L1: 2,
    L2: 2,
    L3: 2,
    EXCLUDE: 1,
  });

  const byKey = new Map(result.endpoints.map((ep) => [`${ep.method} ${ep.path}`, ep]));
  assert.equal(byKey.get('GET /healthz').riskTier, 'EXCLUDE');
  assert.equal(byKey.get('GET /api/v1/dicts/order-statuses').riskTier, 'L0');
  assert.equal(byKey.get('GET /api/v1/orders').riskTier, 'L1');
  assert.deepEqual(byKey.get('GET /api/v1/orders').piiCandidates, ['customerPhone']);
  assert.equal(byKey.get('POST /api/v1/orders/{orderNo}/approve').riskTier, 'L2');
  assert.equal(byKey.get('POST /api/v1/orders/{orderNo}/approve').hitlRequired, true);
  assert.equal(byKey.get('DELETE /api/v1/orders/{orderNo}').riskTier, 'L3');
  assert.equal(byKey.get('POST /api/v1/orders/batch-refund').riskTier, 'L3');

  const md = formatMarkdownReport(result);
  assert.match(md, /Draft OpenAPI AI-Audit Inventory/);
  assert.match(md, /`L2`/);
  assert.match(md, /`L3`/);
});

test('validate-manifest passes on valid sample manifest', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'examples/order-system/tool-manifest.sample.json'), 'utf8'),
  );
  const res = validateToolManifest(manifest);
  assert.equal(res.valid, true, `Expected valid manifest, got errors: ${res.errors.join('; ')}`);
  assert.equal(res.errors.length, 0);
});

test('validate-manifest rejects unsafe L2 without HITL, forbidden caller identity fields, and unapproved L3', () => {
  const unsafe = {
    schemaVersion: '1.0.0',
    systemName: 'unsafe-sample',
    tools: [
      {
        name: 'order_update',
        description: 'Update an order without HITL or confirmationToken.',
        legacyEndpoints: ['PUT /api/v1/orders/{id}'],
        riskTier: 'L2',
        authMode: 'session',
        requiredPermissions: [],
        dataScope: 'tenant',
        hitl: { required: false, mode: 'none', summaryFields: [] },
        outputBudget: { maxBytes: 8192 },
        auditLog: false,
        idempotent: false,
        inputSchema: {
          type: 'object',
          additionalProperties: true,
          properties: {
            currentUserId: { type: 'string' },
          },
        },
      },
      {
        name: 'order_delete',
        description: 'Delete order permanently.',
        legacyEndpoints: ['DELETE /api/v1/orders/{id}'],
        riskTier: 'L3',
        authMode: 'obo_user',
        requiredPermissions: ['order:delete'],
        dataScope: 'tenant',
        hitl: { required: true, mode: 'confirm_card', summaryFields: ['orderId'] },
        outputBudget: { maxBytes: 4096 },
        auditLog: true,
        idempotent: true,
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            orderId: { type: 'string' },
            confirmationToken: { type: 'string' },
          },
        },
      },
    ],
  };

  const res = validateToolManifest(unsafe);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('requires authMode "obo_user"')));
  assert.ok(res.errors.some((e) => e.includes('L2 mutation tool MUST require HITL')));
  assert.ok(res.errors.some((e) => e.includes('must NOT accept caller identity/token field "currentUserId"')));
  assert.ok(res.errors.some((e) => e.includes('must accept optional "confirmationToken"')));
  assert.ok(res.errors.some((e) => e.includes('L3 tool is denied by default')));
});

test('all skills have valid SKILL.md frontmatter matching directory names with uyo- prefix', () => {
  const skillsDir = path.join(ROOT, 'skills');
  const entries = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  assert.equal(entries.length, 5);

  for (const dir of entries) {
    assert.ok(dir.name.startsWith('uyo-'), `Skill directory "${dir.name}" must start with "uyo-"`);
    const skillMdPath = path.join(skillsDir, dir.name, 'SKILL.md');
    assert.ok(fs.existsSync(skillMdPath), `Missing ${skillMdPath}`);
    const content = fs.readFileSync(skillMdPath, 'utf8');
    const fmMatch = /^---\n([\s\S]*?)\n---/.exec(content);
    assert.ok(fmMatch, `${dir.name}/SKILL.md missing YAML frontmatter`);
    const fm = fmMatch[1];
    assert.match(fm, new RegExp(`^name:\\s*${dir.name}$`, 'm'), `${dir.name}/SKILL.md name must match folder`);
    assert.match(fm, /^version:\s*\d+\.\d+\.\d+$/m, `${dir.name}/SKILL.md must declare semver version`);
    assert.match(fm, /^display_name:\s*.+/m, `${dir.name}/SKILL.md must declare display_name`);
    assert.match(fm, /^display_name_en:\s*.+/m, `${dir.name}/SKILL.md must declare display_name_en`);
    assert.match(fm, /^description:\s*.{20,}/m, `${dir.name}/SKILL.md must have a non-trivial description`);
    assert.match(fm, /^description_zh:\s*.{10,}/m, `${dir.name}/SKILL.md must declare description_zh`);
    assert.match(fm, /^description_en:\s*.{10,}/m, `${dir.name}/SKILL.md must declare description_en`);
    assert.match(fm, /^author:\s*uyo$/m, `${dir.name}/SKILL.md must include top-level author: uyo`);
    const zhEx = fm.match(/^examples_zh:\n((?:  - .+\n)+)/m);
    const enEx = fm.match(/^examples_en:\n((?:  - .+\n)+)/m);
    assert.ok(zhEx && enEx, `${dir.name}/SKILL.md must include examples_zh and examples_en`);
    assert.equal(
      zhEx[1].trim().split('\n').length,
      enEx[1].trim().split('\n').length,
      `${dir.name}/SKILL.md examples_zh and examples_en counts must match`,
    );
    assert.match(fm, /author:\s*uyo/m, `${dir.name}/SKILL.md must include author: uyo`);
  }
});
