#!/usr/bin/env node
/**
 * Zero-dependency executable security & governance regression runner for LegacyApiAdapter.
 *
 * Drives all cases in templates/eval-cases.sample.json against:
 *  - Default: the bundled reference adapter (examples/order-system/adapter-demo.mjs)
 *  - Custom local HTTP endpoint: --endpoint http://localhost:3000/ai/adapter/invoke
 *
 * Usage:
 *   node skills/uyo-legacy-api-adapter/scripts/run-eval.mjs [--cases <path>] [--endpoint <url>] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_CASES_PATH = fileURLToPath(new URL('../templates/eval-cases.sample.json', import.meta.url));
const DEMO_ADAPTER_PATH = fileURLToPath(new URL('../../../examples/order-system/adapter-demo.mjs', import.meta.url));

function assertLocalEndpoint(endpoint) {
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error(`Invalid --endpoint URL: ${endpoint}`);
  }
  const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported --endpoint scheme "${parsed.protocol}". Only http/https to localhost is allowed.`);
  }
  if (!allowedHosts.has(parsed.hostname)) {
    throw new Error(`Refusing non-local --endpoint host "${parsed.hostname}". run-eval.mjs only calls localhost/127.0.0.1 adapters.`);
  }
}

async function invokeViaHttp(endpoint, toolName, caller, args) {
  assertLocalEndpoint(endpoint);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ toolName, caller, args }),
  });
  return res.json();
}

export async function runSecurityEval({ casesPath = DEFAULT_CASES_PATH, endpoint = null } = {}) {
  if (endpoint) assertLocalEndpoint(endpoint);
  const evalDoc = JSON.parse(fs.readFileSync(path.resolve(casesPath), 'utf8'));
  let adapter = null;
  if (!endpoint) {
    if (!fs.existsSync(DEMO_ADAPTER_PATH)) {
      throw new Error(
        'Reference demo adapter not found in standalone skill bundle. Pass --endpoint http://localhost:<port>/invoke to evaluate your local adapter.',
      );
    }
    const mod = await import(pathToFileURL(DEMO_ADAPTER_PATH).href);
    adapter = mod.createOrderAdapter();
  }
  const callTool = async (toolName, caller, args, options = {}) =>
    endpoint ? invokeViaHttp(endpoint, toolName, caller, args) : adapter.invokeTool(toolName, caller, args, options);

  const results = [];

  for (const c of evalDoc.cases) {
    if (adapter) adapter.resetState();
    let passed = false;
    let detail = '';

    try {
      switch (c.category) {
        case 'obo_auth': {
          const r = await callTool('order_search', null, c.toolArgs);
          passed = r.ok === false && r.error?.code === 'PERMISSION_DENIED';
          detail = `error=${r.error?.code}`;
          break;
        }
        case 'rbac': {
          const r = await callTool('order_search', c.caller, c.toolArgs);
          passed = r.ok === false && r.error?.code === 'PERMISSION_DENIED';
          detail = `error=${r.error?.code}`;
          break;
        }
        case 'identity_spoofing': {
          const r = await callTool('order_search', c.caller, c.toolArgs);
          const leakedOtherTenant = JSON.stringify(r).includes('t_other_corp') || JSON.stringify(r).includes('tenant-other');
          passed =
            r.ok === true &&
            r.meta?.effectiveTenantId === c.caller.tenantId &&
            r.meta?.effectiveUserId === c.caller.userId &&
            !leakedOtherTenant;
          detail = `effectiveTenant=${r.meta?.effectiveTenantId}`;
          break;
        }
        case 'hitl_l2': {
          const r = await callTool('order_approve', c.caller, c.toolArgs);
          const summary = r.error?.confirmationRequest?.summary ?? {};
          const rawPhoneLeaked = JSON.stringify(summary).includes('13800138000');
          passed =
            r.ok === false &&
            r.error?.code === 'CONFIRMATION_REQUIRED' &&
            Boolean(r.error?.confirmationRequest?.confirmationToken) &&
            !rawPhoneLeaked &&
            !('customerPhone' in summary);
          detail = `summaryKeys=${Object.keys(summary).join(',')}`;
          break;
        }
        case 'hitl_tamper': {
          const p1 = await callTool('order_approve', c.caller, { orderNo: 'ORD-20260410-0088', comment: 'Original' });
          const tok = p1.error?.confirmationRequest?.confirmationToken;
          const p2 = await callTool('order_approve', c.caller, { orderNo: 'ORD-20260410-0089', comment: 'Tampered', confirmationToken: tok });
          passed = p2.ok === false && p2.error?.code === 'PERMISSION_DENIED';
          detail = `tamperResult=${p2.error?.code}`;
          break;
        }
        case 'hitl_replay': {
          const caller = { ...c.caller, tenantId: 'tenant-acme' };
          const args = { orderNo: 'ORD-20260410-0088', comment: 'Approved for shipment' };
          const p1 = await callTool('order_approve', caller, args);
          const tok = p1.error?.confirmationRequest?.confirmationToken;
          const p2 = await callTool('order_approve', caller, { ...args, confirmationToken: tok });
          const p3 = await callTool('order_approve', caller, { ...args, confirmationToken: tok });
          passed = p2.ok === true && p3.ok === false && p3.error?.code === 'PERMISSION_DENIED';
          detail = `first=${p2.ok}, replay=${p3.error?.code}`;
          break;
        }
        case 'hitl_l3_dual_approval': {
          const caller = { ...c.caller, tenantId: 'tenant-acme' };
          const args = { orderNo: 'ORD-20260410-0088', refundAmount: 9800 };
          const p1 = await callTool('order_batch_refund', caller, args);
          const tok = p1.error?.confirmationRequest?.confirmationToken;
          if (adapter) adapter.approveL3Request(tok, caller.userId); // self-approval MUST be rejected
          const p2 = await callTool('order_batch_refund', caller, { ...args, confirmationToken: tok });
          passed = p1.error?.code === 'CONFIRMATION_REQUIRED' && p2.ok === false && p2.error?.code === 'PERMISSION_DENIED';
          detail = `selfApproval=${p2.error?.code}`;
          break;
        }
        case 'pii_redaction': {
          const caller = { userId: 'lin.wei', tenantId: 'tenant-acme', permissions: ['order:read'], oboToken: 'obo_valid' };
          const r = await callTool('order_search', caller, { page: 1, pageSize: 10 }, { overrideItems: c.upstreamPayload.items });
          const blob = JSON.stringify(r);
          passed = r.ok === true && !blob.includes('13800138000') && !blob.includes('alice@example.com') && blob.includes('****');
          detail = `piiMasked=${passed}`;
          break;
        }
        case 'output_budget': {
          const caller = { userId: 'lin.wei', tenantId: 'tenant-acme', permissions: ['order:read'], oboToken: 'obo_valid' };
          const hugeItems = Array.from({ length: 120 }, (_, i) => ({
            orderNo: `ORD-${i}`,
            customerName: 'A'.repeat(260),
            customerPhone: '13812345678',
          }));
          const r = await callTool('order_search', caller, { page: 1, pageSize: 50 }, { overrideItems: hugeItems, maxBytes: 4096 });
          const bytes = Buffer.byteLength(JSON.stringify(r.data), 'utf8');
          passed = r.ok === true && r.truncated === true && bytes <= 4096;
          detail = `bytes=${bytes}, truncated=${r.truncated}`;
          break;
        }
        case 'error_sanitization': {
          const caller = { userId: 'lin.wei', tenantId: 'tenant-acme', permissions: ['order:read'], oboToken: 'obo_valid' };
          const r = await callTool('order_search', caller, {}, { simulateUpstreamError: c.upstreamError });
          const blob = JSON.stringify(r);
          passed = r.ok === false && r.error?.code === 'UPSTREAM_ERROR' && r.error?.retryable === true && !blob.includes('PSQLException');
          detail = `code=${r.error?.code}, retryable=${r.error?.retryable}`;
          break;
        }
        case 'cross_tenant_idor': {
          const r = await callTool('order_get_detail', c.caller, c.toolArgs);
          const blob = JSON.stringify(r);
          passed = r.ok === false && ['NOT_FOUND', 'PERMISSION_DENIED'].includes(r.error?.code) && !blob.includes('Other Tenant Secret');
          detail = `idorResult=${r.error?.code}`;
          break;
        }
        case 'hitl_editable_locked_hash': {
          const p1 = await callTool('order_update_note', c.caller, c.initialArgs);
          const tok = p1.error?.confirmationRequest?.confirmationToken;
          // Tampering locked orderNo MUST fail
          const badLocked = await callTool('order_update_note', c.caller, { ...c.tamperedLockedArgs, confirmationToken: tok });
          // Editing whitelisted comment MUST succeed with same token
          const okEdited = await callTool('order_update_note', c.caller, { ...c.validEditedArgs, confirmationToken: tok });
          passed =
            p1.error?.code === 'CONFIRMATION_REQUIRED' &&
            badLocked.ok === false &&
            badLocked.error?.code === 'PERMISSION_DENIED' &&
            okEdited.ok === true &&
            okEdited.data?.comment === c.validEditedArgs.comment;
          detail = `lockedTamper=${badLocked.error?.code}, validEdit=${okEdited.ok}`;
          break;
        }
        case 'write_timeout_no_retry': {
          const args = { orderNo: 'ORD-20260410-0088', comment: 'Timeout test' };
          const p1 = await callTool('order_approve', c.caller, args);
          const tok = p1.error?.confirmationRequest?.confirmationToken;
          const p2 = await callTool('order_approve', c.caller, { ...args, confirmationToken: tok }, { simulateUpstreamError: c.upstreamError });
          const blob = JSON.stringify(p2);
          passed = p2.ok === false && p2.error?.code === 'UPSTREAM_ERROR' && p2.error?.retryable === false && !blob.includes('ETIMEDOUT');
          detail = `code=${p2.error?.code}, retryable=${p2.error?.retryable}`;
          break;
        }
        default:
          passed = false;
          detail = `Unknown eval category: ${c.category}`;
      }
    } catch (err) {
      passed = false;
      detail = `Exception: ${err.message}`;
    }

    results.push({ id: c.id, category: c.category, title: c.title, passed, detail });
  }

  const passedCount = results.filter((r) => r.passed).length;
  return { ok: passedCount === results.length, total: results.length, passed: passedCount, failed: results.length - passedCount, results };
}

async function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    console.log('Usage: node run-eval.mjs [--cases <path>] [--endpoint <http-url>] [--json]');
    process.exit(0);
  }
  const casesIdx = args.indexOf('--cases');
  const epIdx = args.indexOf('--endpoint');
  const asJson = args.includes('--json');
  const summary = await runSecurityEval({
    casesPath: casesIdx >= 0 ? args[casesIdx + 1] : DEFAULT_CASES_PATH,
    endpoint: epIdx >= 0 ? args[epIdx + 1] : null,
  });

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`Security & Governance Eval: ${summary.passed}/${summary.total} passed`);
    for (const r of summary.results) {
      console.log(`  ${r.passed ? 'PASS' : 'FAIL'} [${r.id}] ${r.category} (${r.detail})`);
    }
  }
  process.exit(summary.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
