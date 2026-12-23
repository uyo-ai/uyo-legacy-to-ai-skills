import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  formatMarkdownReport,
  scanOpenApiSpec,
} from '../skills/uyo-legacy-ai-audit/scripts/scan-openapi.mjs';
import {
  formatStaticMarkdownReport,
  scanRoutesDirectory,
} from '../skills/uyo-legacy-ai-audit/scripts/scan-routes.mjs';
import {
  runSecurityEval,
} from '../skills/uyo-legacy-api-adapter/scripts/run-eval.mjs';
import {
  computeScopeSha256,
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

test('validate-manifest passes on valid sample manifest with machine-readable sign-off and rejects tampered scope', () => {
  const manifestPath = path.join(ROOT, 'examples/order-system/tool-manifest.sample.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const res = validateToolManifest(manifest, { requireSignOff: true, manifestPath });
  assert.equal(res.valid, true, `Expected valid manifest, got errors: ${res.errors.join('; ')}`);
  assert.equal(res.errors.length, 0);
  assert.equal(res.warnings.length, 0, `Expected 0 warnings on sample manifest, got: ${res.warnings.join('; ')}`);

  // Mutating tool scope MUST invalidate sign-off hash
  const mutated = structuredClone(manifest);
  mutated.tools[0].riskTier = 'L2';
  const bad = validateToolManifest(mutated, { requireSignOff: true, manifestPath });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.includes('sourceReport.sha256 mismatch')));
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

test('all skills have clean standard SKILL.md frontmatter, <=230-char description, when_to_use, and WorkBuddy metadata', () => {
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
    assert.match(fm, /^license:\s*MIT$/m, `${dir.name}/SKILL.md must declare license: MIT`);
    assert.match(fm, /^when_to_use:/m, `${dir.name}/SKILL.md must declare when_to_use`);
    const descBlock = /^description:\s*[>|]-?\n((?:  .+\n)+)/m.exec(fm);
    assert.ok(descBlock, `${dir.name}/SKILL.md must have a concise description`);
    const descLen = descBlock[1].replace(/^  /gm, '').trim().length;
    assert.ok(descLen >= 20 && descLen <= 230, `${dir.name}/SKILL.md description length (${descLen}) should be 20..230 chars`);

    if (dir.name === 'uyo-legacy-ai-audit') {
      assert.match(fm, /^allowed-tools:\s*Read,\s*Grep,\s*Glob,\s*Bash\(node:\*\)$/m);
    }

    assert.match(fm, /^  author:\s*uyo$/m, `${dir.name}/SKILL.md must include metadata.author: uyo`);
    assert.match(fm, /^  version:\s*\d+\.\d+\.\d+$/m, `${dir.name}/SKILL.md must include metadata.version`);
    assert.match(fm, /^  display_name:\s*.+/m, `${dir.name}/SKILL.md must include metadata.display_name`);
    const dnEn = /^  display_name_en:\s*(.+)$/m.exec(fm);
    assert.ok(dnEn && dnEn[1].trim().length <= 60, `${dir.name}/SKILL.md metadata.display_name_en must be <= 60 chars`);
    assert.match(fm, /^  description_zh:\s*.{10,}/m, `${dir.name}/SKILL.md must include metadata.description_zh`);
    assert.match(fm, /^  description_en:\s*.{10,}/m, `${dir.name}/SKILL.md must include metadata.description_en`);
    const zhEx = fm.match(/^  examples_zh:\n((?:    - .+\n)+)/m);
    const enEx = fm.match(/^  examples_en:\n((?:    - .+\n?)+)/m);
    assert.ok(zhEx && enEx, `${dir.name}/SKILL.md must include metadata.examples_zh and examples_en`);
    assert.equal(
      zhEx[1].trim().split('\n').length,
      enEx[1].trim().split('\n').length,
      `${dir.name}/SKILL.md examples_zh and examples_en counts must match`,
    );
  }
});

test('validate-manifest supports editable_draft_card and diff_confirm_card while rejecting unsafe editableFields and L3 downgrades', () => {
  const validDraftAndDiff = {
    schemaVersion: '1.0.0',
    systemName: 'order-system',
    tools: [
      {
        name: 'order_create_draft',
        description: 'Create an editable order draft requiring user review before submission.',
        legacyEndpoints: ['POST /api/v1/orders'],
        riskTier: 'L2',
        authMode: 'obo_user',
        requiredPermissions: ['order:create'],
        dataScope: 'tenant',
        hitl: {
          required: true,
          mode: 'editable_draft_card',
          summaryFields: ['customerCode', 'note'],
          editableFields: ['note'],
        },
        outputBudget: { maxBytes: 8192 },
        auditLog: true,
        idempotent: true,
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            customerCode: { type: 'string' },
            note: { type: 'string' },
            idempotencyKey: { type: 'string' },
            confirmationToken: { type: 'string' },
          },
        },
      },
      {
        name: 'order_update_shipping',
        description: 'Update order shipping config with old-to-new diff confirmation.',
        legacyEndpoints: ['PATCH /api/v1/orders/{orderNo}/shipping'],
        riskTier: 'L2',
        authMode: 'obo_user',
        requiredPermissions: ['order:update'],
        dataScope: 'tenant',
        hitl: {
          required: true,
          mode: 'diff_confirm_card',
          summaryFields: ['orderNo', 'carrier'],
          editableFields: ['carrier'],
        },
        outputBudget: { maxBytes: 8192 },
        auditLog: true,
        idempotent: true,
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            orderNo: { type: 'string', description: 'Order identifier' },
            carrier: { type: 'string', description: 'Carrier name' },
            idempotencyKey: { type: 'string' },
            confirmationToken: { type: 'string' },
          },
        },
      },
    ],
  };

  const okRes = validateToolManifest(validDraftAndDiff);
  assert.equal(okRes.valid, true, `Expected valid manifest, got: ${okRes.errors.join('; ')}`);

  const badEditable = {
    schemaVersion: '1.0.0',
    systemName: 'unsafe-draft',
    tools: [
      {
        name: 'order_create_draft',
        description: 'Unsafe editable draft allowing tenantId edit and unknown field.',
        legacyEndpoints: ['POST /api/v1/orders'],
        riskTier: 'L2',
        authMode: 'obo_user',
        requiredPermissions: ['order:create'],
        dataScope: 'tenant',
        hitl: {
          required: true,
          mode: 'editable_draft_card',
          summaryFields: ['note'],
          editableFields: ['tenantId', 'nonExistentField'],
        },
        outputBudget: { maxBytes: 8192 },
        auditLog: true,
        idempotent: true,
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            note: { type: 'string' },
            confirmationToken: { type: 'string' },
          },
        },
      },
      {
        name: 'order_batch_refund',
        description: 'Attempt to downgrade L3 dual_approval to editable_draft_card.',
        legacyEndpoints: ['POST /api/v1/orders/batch-refund'],
        riskTier: 'L3',
        explicitlyApproved: true,
        authMode: 'obo_user',
        requiredPermissions: ['order:refund'],
        dataScope: 'tenant',
        hitl: {
          required: true,
          mode: 'editable_draft_card',
          summaryFields: ['orderNo'],
          editableFields: ['orderNo'],
        },
        outputBudget: { maxBytes: 8192 },
        auditLog: true,
        idempotent: true,
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            orderNo: { type: 'string' },
            confirmationToken: { type: 'string' },
          },
        },
      },
    ],
  };

  const badRes = validateToolManifest(badEditable);
  assert.equal(badRes.valid, false);
  assert.ok(badRes.errors.some((e) => e.includes('must NOT allow editing sensitive/control field "tenantId"')));
  assert.ok(badRes.errors.some((e) => e.includes('unknown inputSchema property "nonExistentField"')));
  assert.ok(badRes.errors.some((e) => e.includes('L3 high-risk tool MUST require hitl.mode = "dual_approval"')));
  assert.ok(badRes.errors.some((e) => e.includes('L3 high-risk tool MUST NOT declare hitl.editableFields')));
  assert.ok(badRes.errors.some((e) => e.includes('must declare "idempotencyKey"')));
});

test('scan-routes statically detects Spring, Express/NestJS, FastAPI, Go Gin, ASP.NET Core, and Laravel routes without OpenAPI', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uyo-routes-test-'));
  try {
    fs.writeFileSync(
      path.join(tmp, 'OrderController.java'),
      `
@RestController
@RequestMapping("/api/v1/orders")
public class OrderController {
  @PreAuthorize("hasAuthority('order:read')")
  @GetMapping("/{id}")
  public OrderDto getOrder() { return null; }

  @PreAuthorize("hasAuthority('order:approve')")
  @PostMapping("/{id}/approve")
  public void approveOrder() {}
}
`,
    );
    fs.writeFileSync(
      path.join(tmp, 'orders.controller.ts'),
      `
@Controller('/api/v1/customers')
export class CustomerController {
  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  async deleteCustomer() {}
}
router.get('/healthz', healthHandler);
`,
    );
    fs.writeFileSync(
      path.join(tmp, 'routes.py'),
      `
router = APIRouter(prefix="/api/v1/dicts")
@router.get("/statuses")
async def list_statuses():
    return []
`,
    );
    fs.writeFileSync(
      path.join(tmp, 'routes.go'),
      `
grp := r.Group("/api/v1/invoices")
grp.POST("/batch-refund", authMiddleware, handleBatchRefund)
`,
    );
    fs.writeFileSync(
      path.join(tmp, 'WarehousesController.cs'),
      `
[ApiController]
[Route("api/v1/[controller]")]
[Authorize(Policy = "WarehouseRead")]
public class WarehousesController : ControllerBase {
  [HttpGet("{id}")]
  public Task<IActionResult> GetWarehouse(string id) => Task.FromResult<IActionResult>(Ok());

  [Authorize(Roles = "Manager")]
  [HttpPost("{id}/dispatch")]
  public Task<IActionResult> DispatchOrder(string id) => Task.FromResult<IActionResult>(Ok());
}
`,
    );
    fs.writeFileSync(
      path.join(tmp, 'api.php'),
      `<?php
Route::prefix('/api/v1/contracts')->middleware('auth:sanctum')->group(function () {
    Route::get('/{id}', [ContractController::class, 'show'])->middleware('can:contract:read');
    Route::delete('/{id}', [ContractController::class, 'destroy'])->middleware('can:contract:delete');
});
Route::prefix('/api/v1/vendors')->middleware('auth:sanctum')->group(function () {
    Route::post('/{id}/approve', [VendorController::class, 'approve']);
});
Route::get('/api/v1/public/regions', [RegionController::class, 'index']);
`,
    );

    const result = scanRoutesDirectory(tmp);
    assert.equal(result.summary.mode, 'static-heuristic');
    assert.equal(result.summary.totalEndpoints, 12);

    const byKey = new Map(result.endpoints.map((ep) => [`${ep.method} ${ep.path}`, ep]));
    assert.equal(byKey.get('GET /api/v1/orders/{id}').riskTier, 'L1');
    assert.ok(byKey.get('GET /api/v1/orders/{id}').authAnnotations[0].includes('order:read'));
    assert.equal(byKey.get('POST /api/v1/orders/{id}/approve').riskTier, 'L2');
    assert.equal(byKey.get('DELETE /api/v1/customers/{id}').riskTier, 'L3');
    assert.equal(byKey.get('GET /healthz').riskTier, 'EXCLUDE');
    assert.equal(byKey.get('GET /api/v1/dicts/statuses').riskTier, 'L0');
    assert.equal(byKey.get('POST /api/v1/invoices/batch-refund').riskTier, 'L3');
    assert.equal(byKey.get('GET /api/v1/warehouses/{id}').riskTier, 'L1');
    assert.equal(byKey.get('POST /api/v1/warehouses/{id}/dispatch').riskTier, 'L2');
    assert.equal(byKey.get('GET /api/v1/contracts/{id}').riskTier, 'L1');
    assert.equal(byKey.get('DELETE /api/v1/contracts/{id}').riskTier, 'L3');
    assert.equal(byKey.get('POST /api/v1/vendors/{id}/approve').riskTier, 'L2');
    assert.equal(byKey.get('GET /api/v1/public/regions').riskTier, 'L0');

    const md = formatStaticMarkdownReport(result);
    assert.match(md, /Best-Effort Heuristic/);
    assert.match(md, /piiScanSupported: false/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('adapter templates and security eval baseline satisfy hardened governance contracts', () => {
  const evalPath = path.join(ROOT, 'skills/uyo-legacy-api-adapter/templates/eval-cases.sample.json');
  const evalDoc = JSON.parse(fs.readFileSync(evalPath, 'utf8'));
  assert.ok(Array.isArray(evalDoc.cases) && evalDoc.cases.length >= 10);
  const categories = new Set(evalDoc.cases.map((c) => c.category));
  for (const req of ['obo_auth', 'rbac', 'identity_spoofing', 'hitl_l2', 'hitl_tamper', 'hitl_replay', 'hitl_l3_dual_approval', 'pii_redaction', 'output_budget', 'error_sanitization']) {
    assert.ok(categories.has(req), `Missing eval category "${req}"`);
  }

  const javaTpl = fs.readFileSync(path.join(ROOT, 'skills/uyo-legacy-api-adapter/templates/java-spring-adapter.java'), 'utf8');
  assert.match(javaTpl, /toCanonicalJson/);
  assert.match(javaTpl, /consumeDualApproval/);
  assert.match(javaTpl, /buildSafeSummary/);
  assert.doesNotMatch(javaTpl, /new TreeMap<>\(rawArgs\)/);

  const goTpl = fs.readFileSync(path.join(ROOT, 'skills/uyo-legacy-api-adapter/templates/go-gin-adapter.go'), 'utf8');
  assert.match(goTpl, /ConsumeDualApproval/);
  assert.match(goTpl, /buildSafeSummary/);
  assert.doesNotMatch(goTpl, /Message:\s*err\.Error\(\)/);

  const csTpl = fs.readFileSync(path.join(ROOT, 'skills/uyo-legacy-api-adapter/templates/csharp-aspnet-adapter.cs'), 'utf8');
  assert.match(csTpl, /ConsumeDualApprovalAsync/);
  assert.match(csTpl, /BuildSafeSummary/);
  assert.match(csTpl, /CanonicalArgsHash/);
  assert.match(csTpl, /value is IDictionary dict/);
  assert.doesNotMatch(csTpl, /\(T\)RedactPii/);

  const phpTpl = fs.readFileSync(path.join(ROOT, 'skills/uyo-legacy-api-adapter/templates/php-laravel-adapter.php'), 'utf8');
  assert.match(phpTpl, /consumeDualApproval/);
  assert.match(phpTpl, /buildSafeSummary/);
  assert.match(phpTpl, /canonicalArgsHash/);
  assert.match(phpTpl, /editableFields/);
  assert.match(phpTpl, /retryable.*!\$isMutation/);
});

test('validate-manifest emits schema quality warnings for missing descriptions, date formats, and status enums', () => {
  const lowQuality = {
    schemaVersion: '1.0.0',
    systemName: 'quality-check',
    tools: [
      {
        name: 'order_query_range',
        description: 'Query orders within a date range and status.',
        legacyEndpoints: ['GET /api/v1/orders'],
        riskTier: 'L1',
        authMode: 'obo_user',
        requiredPermissions: ['order:read'],
        dataScope: 'tenant',
        hitl: { required: false, mode: 'none', summaryFields: [] },
        isListQuery: true,
        outputBudget: { maxItems: 20, maxBytes: 8192 },
        auditLog: true,
        idempotent: true,
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            startDate: { type: 'string' },
            order_status: { type: 'string' },
            page: { type: 'integer', description: 'Page number', minimum: 1 },
            pageSize: { type: 'integer', description: 'Page size', minimum: 1, maximum: 50 },
          },
        },
      },
    ],
  };

  const res = validateToolManifest(lowQuality);
  assert.equal(res.valid, true);
  assert.ok(res.warnings.some((w) => w.includes('startDate') && w.includes('missing a clear "description"')));
  assert.ok(res.warnings.some((w) => w.includes('startDate') && w.includes('format')));
  assert.ok(res.warnings.some((w) => w.includes('order_status') && w.includes('enum')));
});

test('scan-routes strips comments, handles Spring array paths, ignores Feign clients, and detects global auth filters', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uyo-routes-noise-'));
  try {
    fs.writeFileSync(
      path.join(tmp, 'OrderController.java'),
      `
@RestController
@RequestMapping(value = {"/api/v1/orders", "/api/v2/orders"})
public class OrderController {
  // @DeleteMapping("/commented-out-delete")
  /* @PostMapping("/block-commented-route") */
  @GetMapping({"/list", "/summary"})
  public void listOrders() {}
}
`,
    );
    fs.writeFileSync(
      path.join(tmp, 'InventoryFeignClient.java'),
      `
@FeignClient(name = "inventory-service")
public interface InventoryFeignClient {
  @GetMapping("/internal/stock/{sku}")
  Object getStock();
}
`,
    );
    fs.writeFileSync(
      path.join(tmp, 'AuthFilter.java'),
      `
public class JwtAuthFilter extends OncePerRequestFilter {
  // centralized METHOD + PATH auth filter
}
`,
    );

    const res = scanRoutesDirectory(tmp);
    assert.equal(res.summary.totalEndpoints, 4);
    assert.equal(res.summary.centralizedAuthDetected, true);
    const paths = res.endpoints.map((e) => e.path).sort();
    assert.deepEqual(paths, [
      '/api/v1/orders/list',
      '/api/v1/orders/summary',
      '/api/v2/orders/list',
      '/api/v2/orders/summary',
    ]);
    assert.ok(res.endpoints.every((e) => e.reasons.some((r) => r.includes('centralized auth filter detected'))));
    assert.equal(res.summary.piiScanSupported, false);
    const md = formatStaticMarkdownReport(res);
    assert.match(md, /Centralized Auth Filter\/Interceptor Detected/);
    assert.match(md, /piiScanSupported: false/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('run-eval executes all 13 security & governance regression cases and blocks non-local endpoints', async () => {
  const summary = await runSecurityEval();
  assert.equal(summary.total, 13);
  assert.equal(summary.ok, true, `Failed eval cases: ${summary.results.filter((r) => !r.passed).map((r) => `${r.id}:${r.detail}`).join('; ')}`);

  await assert.rejects(
    () => runSecurityEval({ endpoint: 'https://example.com/invoke' }),
    /Refusing non-local --endpoint host/,
  );
});

test('cross-language canonical SHA-256 golden hash matches between Node/TS and Python templates (including UTF-8 and <>&)', () => {
  const goldenObj = {
    z: '中文 & <tag> > 0',
    a: { d: [3, 2, 1], b: true, c: null },
  };
  const canonicalize = (v) =>
    Array.isArray(v)
      ? v.map(canonicalize)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonicalize(v[k])]))
        : v;
  const nodeHash = crypto.createHash('sha256').update(JSON.stringify(canonicalize(goldenObj))).digest('hex');

  const pyTplDir = path.join(ROOT, 'skills/uyo-legacy-api-adapter/templates');
  let pyHash = null;
  try {
    pyHash = execFileSync(
      'python3',
      [
        '-c',
        `import importlib.util, json, sys; spec = importlib.util.spec_from_file_location("adapter_tpl", ${JSON.stringify(path.join(pyTplDir, 'python-fastmcp-adapter.py'))}); mod = importlib.util.module_from_spec(spec); sys.modules["adapter_tpl"] = mod; spec.loader.exec_module(mod); print(mod.canonical_args_hash(json.loads(${JSON.stringify(JSON.stringify(goldenObj))})))`,
      ],
      { encoding: 'utf8' },
    ).trim();
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  if (pyHash !== null) {
    assert.equal(pyHash, nodeHash, `Cross-language canonical hash mismatch: py=${pyHash} vs node=${nodeHash}`);
  }
});

test('scan-openapi prepends OpenAPI 3 servers basePath and caps suggestedToolName at 48 chars', () => {
  const spec = {
    openapi: '3.0.3',
    info: { title: 'Test', version: '1.0' },
    servers: [{ url: 'https://erp.example.com/gateway/v2' }],
    paths: {
      '/orders/very_long_segment_name_that_exceeds_forty_eight_characters_easily': {
        get: { summary: 'Long route', security: [] },
      },
    },
  };
  const res = scanOpenApiSpec(spec);
  assert.equal(res.summary.basePath, '/gateway/v2');
  assert.equal(res.endpoints[0].path, '/gateway/v2/orders/very_long_segment_name_that_exceeds_forty_eight_characters_easily');
  assert.ok(res.endpoints[0].suggestedToolName.length <= 48);
  assert.ok(res.endpoints[0].reasons.some((r) => r.includes('Explicitly marked public')));
});
