#!/usr/bin/env node
/**
 * Zero-dependency end-to-end reference Adapter & CLI demo for uyo-legacy-to-ai-skills.
 * Exports createOrderAdapter() for runnable security regression evaluation (run-eval.mjs)
 * and executes an interactive 7-step CLI walkthrough when invoked directly.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SEED_ORDERS = [
  {
    orderNo: 'ORD-20260410-0088',
    tenantId: 'tenant-acme',
    customerName: 'Acme Manufacturing Co.',
    customerPhone: '13812345678',
    customerEmail: 'procurement@acme.example.com',
    amountCents: 12850000,
    status: 'pending_approval',
    comment: '',
  },
  {
    orderNo: 'ORD-20260410-0089',
    tenantId: 'tenant-acme',
    customerName: 'Northstar Logistics Ltd.',
    customerPhone: '13987652041',
    customerEmail: 'ops@northstar.example.com',
    amountCents: 4620000,
    status: 'pending_approval',
    comment: '',
  },
  {
    orderNo: 'ORD-20260410-9999',
    tenantId: 'tenant-other',
    customerName: 'Other Tenant Secret Corp',
    customerPhone: '13500009999',
    customerEmail: 'ceo@other.example.com',
    amountCents: 99900000,
    status: 'pending_approval',
    comment: '',
  },
];

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (value[k] !== undefined) out[k] = canonicalize(value[k]);
    }
    return out;
  }
  return value;
}

function canonicalSha256(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(obj))).digest('hex');
}

function redactPii(value, piiSet) {
  if (!value || typeof value !== 'object' || piiSet.size === 0) return value;
  if (Array.isArray(value)) return value.map((item) => redactPii(item, piiSet));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (piiSet.has(k) && typeof v === 'string') {
      if (k.toLowerCase().includes('email') && v.includes('@')) {
        out[k] = v.replace(/^(.).+(@.+)$/, '$1***$2');
      } else if (/^\d{11}$/.test(v)) {
        out[k] = v.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
      } else {
        out[k] = v.length <= 4 ? '****' : `${v.slice(0, 2)}****${v.slice(-2)}`;
      }
    } else {
      out[k] = redactPii(v, piiSet);
    }
  }
  return out;
}

function excludeKeys(obj, keySet) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!keySet.has(k)) out[k] = v;
  }
  return out;
}

function applyBudget(data, maxItems, maxBytes) {
  let truncated = false;
  let result = data;
  if (result && typeof result === 'object' && Array.isArray(result.items)) {
    let items = [...result.items];
    if (items.length > maxItems) {
      items = items.slice(0, maxItems);
      truncated = true;
    }
    while (items.length > 0 && Buffer.byteLength(JSON.stringify({ ...result, items, truncated: true }), 'utf8') > maxBytes) {
      items.pop();
      truncated = true;
    }
    result = { ...result, items, truncated };
  }
  return { data: result, truncated };
}

export function createOrderAdapter() {
  let orders = SEED_ORDERS.map((o) => ({ ...o }));
  const tokenStore = new Map();
  const auditTrail = [];
  const piiSet = new Set(['customerPhone', 'customerEmail', 'idCardNo']);

  function recordAudit(entry) {
    auditTrail.push({ timestamp: new Date().toISOString(), ...entry });
  }

  function resetState() {
    orders = SEED_ORDERS.map((o) => ({ ...o }));
    tokenStore.clear();
    auditTrail.length = 0;
  }

  function approveL3Request(token, approverId) {
    const rec = tokenStore.get(token);
    if (!rec) return false;
    rec.approverId = approverId;
    rec.approvalStatus = 'APPROVED';
    return true;
  }

  function invokeTool(toolName, caller, rawArgs = {}, options = {}) {
    const traceId = `tr_${crypto.randomBytes(3).toString('hex')}`;
    const toolSpecs = {
      order_search: { riskTier: 'L1', requiredPermissions: ['order:read'], summaryFields: [], editableFields: [] },
      order_get_detail: { riskTier: 'L1', requiredPermissions: ['order:read'], summaryFields: [], editableFields: [] },
      order_approve: { riskTier: 'L2', requiredPermissions: ['order:approve'], summaryFields: ['orderNo', 'comment'], editableFields: [] },
      order_update_note: { riskTier: 'L2', requiredPermissions: ['order:approve'], summaryFields: ['orderNo', 'comment'], editableFields: ['comment'] },
      order_batch_refund: { riskTier: 'L3', requiredPermissions: ['order:refund'], summaryFields: ['orderNo', 'refundAmount'], editableFields: [] },
    };
    const spec = toolSpecs[toolName];
    if (!spec) {
      return { ok: false, error: { code: 'NOT_FOUND', message: `Unknown tool: ${toolName}`, retryable: false } };
    }

    const { confirmationToken, approvalRequestId: _ignoredReq, ...businessArgs } = rawArgs ?? {};
    const editableSet = spec.riskTier === 'L2' ? new Set(spec.editableFields) : new Set();
    const argsHash = canonicalSha256(businessArgs);
    const verificationHash = editableSet.size > 0
      ? canonicalSha256(excludeKeys(businessArgs, editableSet))
      : argsHash;
    const isMutation = spec.riskTier === 'L2' || spec.riskTier === 'L3';

    // Stage 1: OBO Auth
    if (!caller?.userId || !caller?.oboToken) {
      recordAudit({ traceId, tool: toolName, riskTier: spec.riskTier, outcome: 'PERMISSION_DENIED' });
      return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'Valid OBO user session required.', retryable: false } };
    }

    // Stage 2: RBAC
    const perms = Array.isArray(caller.permissions) ? caller.permissions : [];
    const missingPerm = spec.requiredPermissions.find((p) => !perms.includes(p));
    if (missingPerm) {
      recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: spec.riskTier, outcome: 'PERMISSION_DENIED' });
      return { ok: false, error: { code: 'PERMISSION_DENIED', message: `Missing permission: ${missingPerm}`, retryable: false } };
    }

    // Stage 4: Server-side HITL (L2 / L3)
    if (isMutation) {
      const dualRequired = spec.riskTier === 'L3';
      if (!confirmationToken) {
        const token = `ctok_${crypto.randomBytes(6).toString('hex')}`;
        tokenStore.set(token, {
          requesterId: caller.userId,
          toolName,
          verificationHash,
          dualRequired,
          approverId: null,
          approvalStatus: 'PENDING',
          expiresAt: Date.now() + 300_000,
          used: false,
        });
        const projected = {};
        for (const f of spec.summaryFields) {
          if (f in businessArgs) projected[f] = businessArgs[f];
        }
        const safeSummary = redactPii(projected, piiSet);
        recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: spec.riskTier, outcome: 'CONFIRMATION_REQUIRED', confirmationTokenId: token });
        return {
          ok: false,
          error: {
            code: 'CONFIRMATION_REQUIRED',
            message: dualRequired
              ? 'Dual approval by a different reviewer is required.'
              : 'Human confirmation required before mutating business state.',
            retryable: false,
            confirmationRequest: {
              confirmationToken: token,
              expiresInSeconds: 300,
              summary: safeSummary,
              dualApprovalRequired: dualRequired,
              ...(editableSet.size > 0 ? { editableFields: [...editableSet] } : {}),
            },
          },
        };
      }

      const rec = tokenStore.get(confirmationToken);
      const validBase =
        rec &&
        !rec.used &&
        rec.expiresAt >= Date.now() &&
        rec.requesterId === caller.userId &&
        rec.toolName === toolName &&
        rec.verificationHash === verificationHash;
      const validDual = !dualRequired || (rec && rec.approvalStatus === 'APPROVED' && rec.approverId && rec.approverId !== caller.userId);
      if (!validBase || !validDual) {
        recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: spec.riskTier, outcome: 'INVALID_CONFIRMATION_TOKEN', confirmationTokenId: confirmationToken });
        return {
          ok: false,
          error: {
            code: 'PERMISSION_DENIED',
            message: dualRequired
              ? 'Invalid, expired, self-approved, or argument-mismatched dual-approval token.'
              : 'Invalid, expired, replayed, or argument-mismatched confirmationToken.',
            retryable: false,
          },
        };
      }
      rec.used = true;
    }

    // Stage 5: Legacy Execution (with optional simulated upstream failure/timeout for evals)
    try {
      if (options.simulateUpstreamError) {
        throw new Error(options.simulateUpstreamError);
      }

      if (toolName === 'order_search') {
        const pageSize = Math.min(Number(businessArgs.pageSize ?? 20), 50);
        const rawList = Array.isArray(options.overrideItems)
          ? options.overrideItems
          : orders.filter((o) => o.tenantId === caller.tenantId).filter((o) => !businessArgs.status || o.status === businessArgs.status);
        const safeItems = redactPii(rawList, piiSet);
        const maxBytes = options.maxBytes ?? 16384;
        const budgeted = applyBudget({ items: safeItems, total: rawList.length }, pageSize, maxBytes);
        recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: 'L1', outcome: 'OK', rows: budgeted.data.items.length });
        return {
          ok: true,
          data: budgeted.data,
          truncated: budgeted.truncated,
          meta: { traceId, riskTier: 'L1', dataScope: 'tenant', effectiveTenantId: caller.tenantId, effectiveUserId: caller.userId, piiRedacted: true },
        };
      }

      if (toolName === 'order_get_detail') {
        // Anti-IDOR: strictly enforce caller.tenantId ownership
        const found = orders.find((o) => o.orderNo === businessArgs.orderNo && o.tenantId === caller.tenantId);
        if (!found) {
          recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: 'L1', outcome: 'NOT_FOUND' });
          return { ok: false, error: { code: 'NOT_FOUND', message: `Order ${businessArgs.orderNo} not found in caller tenant scope.`, retryable: false } };
        }
        recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: 'L1', outcome: 'OK' });
        return { ok: true, data: redactPii(found, piiSet), meta: { traceId, riskTier: 'L1', dataScope: 'tenant' } };
      }

      if (toolName === 'order_approve' || toolName === 'order_update_note') {
        const target = orders.find((o) => o.orderNo === businessArgs.orderNo && o.tenantId === caller.tenantId);
        if (!target) {
          return { ok: false, error: { code: 'NOT_FOUND', message: `Order ${businessArgs.orderNo} not found in tenant scope.`, retryable: false } };
        }
        if (toolName === 'order_approve') target.status = 'approved';
        if (typeof businessArgs.comment === 'string') target.comment = businessArgs.comment;
        recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: 'L2', outcome: 'OK', confirmationTokenId: confirmationToken, orderNo: target.orderNo, argsHash, verificationHash });
        return {
          ok: true,
          data: { orderNo: target.orderNo, status: target.status, comment: target.comment, approvedBy: caller.userId },
          meta: { traceId, riskTier: 'L2', confirmationTokenId: confirmationToken },
        };
      }

      if (toolName === 'order_batch_refund') {
        const target = orders.find((o) => o.orderNo === businessArgs.orderNo && o.tenantId === caller.tenantId);
        if (!target) {
          return { ok: false, error: { code: 'NOT_FOUND', message: `Order ${businessArgs.orderNo} not found in tenant scope.`, retryable: false } };
        }
        target.status = 'refunded';
        recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: 'L3', outcome: 'OK', confirmationTokenId: confirmationToken, orderNo: target.orderNo });
        return { ok: true, data: { orderNo: target.orderNo, status: target.status }, meta: { traceId, riskTier: 'L3' } };
      }
    } catch {
      recordAudit({ traceId, userId: caller.userId, tenantId: caller.tenantId, tool: toolName, riskTier: spec.riskTier, outcome: 'ERROR' });
      return {
        ok: false,
        error: {
          code: 'UPSTREAM_ERROR',
          message: 'Upstream business service failed. Check server audit logs using traceId.',
          retryable: !isMutation,
          ...(isMutation
            ? { suggestedAction: 'Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey first.' }
            : {}),
        },
      };
    }
    return { ok: false, error: { code: 'UPSTREAM_ERROR', message: 'Unhandled tool execution path.', retryable: false } };
  }

  return { invokeTool, resetState, approveL3Request, getAuditTrail: () => [...auditTrail] };
}

function runCliDemo() {
  const adapter = createOrderAdapter();
  const caller = {
    userId: 'lin.wei',
    tenantId: 'tenant-acme',
    permissions: ['order:read', 'order:approve'],
    oboToken: 'Bearer eyJhbGciOi...demo-obo-jwt',
  };
  const section = (title) => console.log(`\n=== ${title} ===`);

  section('1. Unauthenticated caller rejected (OBO guardrail)');
  console.log(JSON.stringify(adapter.invokeTool('order_search', null, { status: 'pending_approval' }), null, 2));

  section('2. L1 Read (OBO tenant isolation + PII redaction)');
  console.log(JSON.stringify(adapter.invokeTool('order_search', caller, { status: 'pending_approval', pageSize: 10 }), null, 2));

  section('3. L2 Write without confirmationToken -> Paused for HITL');
  const firstAttempt = adapter.invokeTool('order_approve', caller, { orderNo: 'ORD-20260410-0088', comment: 'VIP priority shipment' });
  console.log(JSON.stringify(firstAttempt, null, 2));
  const issuedToken = firstAttempt.error.confirmationRequest.confirmationToken;

  section('4. L2 Write with tampered arguments -> Rejected');
  console.log(JSON.stringify(adapter.invokeTool('order_approve', caller, { orderNo: 'ORD-20260410-0089', comment: 'Tampered target!', confirmationToken: issuedToken }), null, 2));

  section('5. L2 Write with valid confirmationToken -> Approved once');
  console.log(JSON.stringify(adapter.invokeTool('order_approve', caller, { orderNo: 'ORD-20260410-0088', comment: 'VIP priority shipment', confirmationToken: issuedToken }), null, 2));

  section('6. L2 Replay attack with already-consumed token -> Rejected');
  console.log(JSON.stringify(adapter.invokeTool('order_approve', caller, { orderNo: 'ORD-20260410-0088', comment: 'VIP priority shipment', confirmationToken: issuedToken }), null, 2));

  section('7. Structured Audit Trail');
  console.log(JSON.stringify(adapter.getAuditTrail(), null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCliDemo();
}
