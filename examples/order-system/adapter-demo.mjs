#!/usr/bin/env node
/**
 * Zero-dependency end-to-end CLI demo for uyo-legacy-to-ai-skills.
 * Demonstrates the 8-stage intermediate Adapter pipeline:
 *  1. Auth rejection when OBO user context is missing
 *  2. L1 Read with OBO tenant scope, PII redaction, and output budget
 *  3. L2 Write blocked without confirmationToken (issues single-use argsHash-bound token)
 *  4. L2 Write rejected when arguments are tampered after token issuance
 *  5. L2 Write succeeds once with valid confirmationToken + audit log, and rejects replay
 */
import crypto from 'node:crypto';

const LEGACY_ORDERS = [
  {
    orderNo: 'ORD-20260410-0088',
    tenantId: 'tenant-acme',
    customerName: 'Acme Manufacturing Co.',
    customerPhone: '13812345678',
    customerEmail: 'procurement@acme.example.com',
    amountCents: 12850000,
    status: 'pending_approval',
  },
  {
    orderNo: 'ORD-20260410-0089',
    tenantId: 'tenant-acme',
    customerName: 'Northstar Logistics Ltd.',
    customerPhone: '13987652041',
    customerEmail: 'ops@northstar.example.com',
    amountCents: 4620000,
    status: 'pending_approval',
  },
  {
    orderNo: 'ORD-20260410-9999',
    tenantId: 'tenant-other',
    customerName: 'Other Tenant Secret Corp',
    customerPhone: '13500009999',
    customerEmail: 'ceo@other.example.com',
    amountCents: 99900000,
    status: 'pending_approval',
  },
];

const tokenStore = new Map();
const auditTrail = [];

function sha256(obj) {
  const keys = Object.keys(obj).sort();
  const canonical = JSON.stringify(obj, keys);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function maskPii(row) {
  return {
    ...row,
    customerPhone: row.customerPhone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
    customerEmail: row.customerEmail.replace(/^(.).+(@.+)$/, '$1***$2'),
  };
}

function recordAudit(entry) {
  auditTrail.push({ timestamp: new Date().toISOString(), ...entry });
}

function runOrderSearch(userCtx, args = {}) {
  const traceId = `tr_${crypto.randomBytes(3).toString('hex')}`;
  if (!userCtx?.userId || !userCtx?.oboToken) {
    recordAudit({ traceId, tool: 'order_search', riskTier: 'L1', outcome: 'PERMISSION_DENIED' });
    return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'Valid OBO user session required.' } };
  }
  if (!userCtx.permissions.includes('order:read')) {
    recordAudit({ traceId, userId: userCtx.userId, tool: 'order_search', riskTier: 'L1', outcome: 'PERMISSION_DENIED' });
    return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'Missing permission: order:read' } };
  }

  const pageSize = Math.min(Number(args.pageSize ?? 20), 50);
  const scoped = LEGACY_ORDERS
    .filter((o) => o.tenantId === userCtx.tenantId)
    .filter((o) => !args.status || o.status === args.status)
    .slice(0, pageSize)
    .map(maskPii);

  recordAudit({ traceId, userId: userCtx.userId, tenantId: userCtx.tenantId, tool: 'order_search', riskTier: 'L1', outcome: 'OK', rows: scoped.length });
  return {
    ok: true,
    data: { items: scoped, total: scoped.length, truncated: false },
    meta: { traceId, riskTier: 'L1', dataScope: 'tenant', piiRedacted: true },
  };
}

function runOrderApprove(userCtx, args = {}) {
  const traceId = `tr_${crypto.randomBytes(3).toString('hex')}`;
  if (!userCtx?.userId || !userCtx?.oboToken) {
    return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'Valid OBO user session required.' } };
  }
  if (!userCtx.permissions.includes('order:approve')) {
    return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'Missing permission: order:approve' } };
  }

  const { confirmationToken, ...businessArgs } = args;
  const argsHash = sha256(businessArgs);

  if (!confirmationToken) {
    const token = `ctok_${crypto.randomBytes(6).toString('hex')}`;
    tokenStore.set(token, {
      userId: userCtx.userId,
      toolName: 'order_approve',
      argsHash,
      expiresAt: Date.now() + 300_000,
      used: false,
    });
    recordAudit({ traceId, userId: userCtx.userId, tool: 'order_approve', riskTier: 'L2', outcome: 'CONFIRMATION_REQUIRED', confirmationTokenId: token });
    return {
      ok: false,
      error: {
        code: 'CONFIRMATION_REQUIRED',
        message: 'Human confirmation required before approving order.',
        confirmationRequest: {
          confirmationToken: token,
          expiresInSeconds: 300,
          summary: { orderNo: businessArgs.orderNo, comment: businessArgs.comment ?? '', action: 'pending_approval -> approved' },
        },
      },
    };
  }

  const record = tokenStore.get(confirmationToken);
  if (!record || record.used || record.expiresAt < Date.now() || record.userId !== userCtx.userId || record.argsHash !== argsHash) {
    recordAudit({ traceId, userId: userCtx.userId, tool: 'order_approve', riskTier: 'L2', outcome: 'INVALID_CONFIRMATION_TOKEN', confirmationTokenId: confirmationToken });
    return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'Invalid, expired, replayed, or argument-mismatched confirmationToken.' } };
  }
  record.used = true;

  const target = LEGACY_ORDERS.find((o) => o.orderNo === businessArgs.orderNo && o.tenantId === userCtx.tenantId);
  if (!target) {
    return { ok: false, error: { code: 'NOT_FOUND', message: `Order ${businessArgs.orderNo} not found in tenant scope.` } };
  }
  target.status = 'approved';

  recordAudit({ traceId, userId: userCtx.userId, tenantId: userCtx.tenantId, tool: 'order_approve', riskTier: 'L2', outcome: 'OK', confirmationTokenId: confirmationToken, orderNo: target.orderNo });
  return {
    ok: true,
    data: { orderNo: target.orderNo, status: target.status, approvedBy: userCtx.userId },
    meta: { traceId, riskTier: 'L2', confirmationTokenId: confirmationToken },
  };
}

function section(title) {
  console.log(`\n=== ${title} ===`);
}

const caller = {
  userId: 'lin.wei',
  tenantId: 'tenant-acme',
  permissions: ['order:read', 'order:approve'],
  oboToken: 'Bearer eyJhbGciOi...demo-obo-jwt',
};

section('1. Unauthenticated caller rejected (OBO guardrail)');
console.log(JSON.stringify(runOrderSearch(null, { status: 'pending_approval' }), null, 2));

section('2. L1 Read (OBO tenant isolation + PII redaction)');
console.log(JSON.stringify(runOrderSearch(caller, { status: 'pending_approval', pageSize: 10 }), null, 2));

section('3. L2 Write without confirmationToken -> Paused for HITL');
const firstAttempt = runOrderApprove(caller, { orderNo: 'ORD-20260410-0088', comment: 'VIP priority shipment' });
console.log(JSON.stringify(firstAttempt, null, 2));
const issuedToken = firstAttempt.error.confirmationRequest.confirmationToken;

section('4. L2 Write with tampered arguments -> Rejected');
console.log(
  JSON.stringify(
    runOrderApprove(caller, { orderNo: 'ORD-20260410-0089', comment: 'Tampered target!', confirmationToken: issuedToken }),
    null,
    2,
  ),
);

section('5. L2 Write with valid confirmationToken -> Approved once');
console.log(
  JSON.stringify(
    runOrderApprove(caller, { orderNo: 'ORD-20260410-0088', comment: 'VIP priority shipment', confirmationToken: issuedToken }),
    null,
    2,
  ),
);

section('6. L2 Replay attack with already-consumed token -> Rejected');
console.log(
  JSON.stringify(
    runOrderApprove(caller, { orderNo: 'ORD-20260410-0088', comment: 'VIP priority shipment', confirmationToken: issuedToken }),
    null,
    2,
  ),
);

section('7. Structured Audit Trail');
console.log(JSON.stringify(auditTrail, null, 2));
