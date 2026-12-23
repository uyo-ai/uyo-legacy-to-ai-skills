import crypto from 'node:crypto';

export type RiskTier = 'L0' | 'L1' | 'L2' | 'L3';

export interface CallerContext {
  userId: string;
  tenantId: string;
  departmentId?: string;
  permissions: readonly string[];
  oboToken: string;
  traceId: string;
  conversationId?: string;
}

export interface ToolResult<T = unknown> {
  ok: boolean;
  data?: T;
  truncated?: boolean;
  error?: {
    code:
      | 'CONFIRMATION_REQUIRED'
      | 'PERMISSION_DENIED'
      | 'VALIDATION_ERROR'
      | 'NOT_FOUND'
      | 'CONFLICT'
      | 'UPSTREAM_ERROR';
    message: string;
    retryable: boolean;
    suggestedAction?: string;
    confirmationRequest?: {
      confirmationToken: string;
      expiresAt: string;
      title: string;
      summary: Record<string, unknown>;
      dualApprovalRequired?: boolean;
      editableFields?: readonly string[];
    };
  };
}

export interface ConfirmationStore {
  issue(record: {
    userId: string;
    toolName: string;
    lockedArgsHash: string;
    ttlSeconds: number;
    dualApprovalRequired?: boolean;
  }): Promise<{ token: string; expiresAt: string }>;
  consume(input: {
    token: string;
    userId: string;
    toolName: string;
    lockedArgsHash: string;
  }): Promise<boolean>;
  /**
   * L3 dual-approval atomic consume.
   * Server-side store MUST verify an independent approver record where
   * approverId !== requesterId (never trust LLM-provided approverId).
   */
  consumeDualApproval?(input: {
    token: string;
    requesterId: string;
    toolName: string;
    lockedArgsHash: string;
  }): Promise<boolean>;
}

/**
 * Reference atomic in-memory ConfirmationStore (single-node dev & unit tests).
 * For multi-instance production deployments, replace with Redis compare-and-delete (Lua) or DB row lock.
 */
export class InMemoryConfirmationStore implements ConfirmationStore {
  private readonly records = new Map<
    string,
    {
      requesterId: string;
      toolName: string;
      lockedArgsHash: string;
      dualApprovalRequired: boolean;
      approverId?: string;
      approved: boolean;
      expiresAtMs: number;
    }
  >();

  async issue(record: {
    userId: string;
    toolName: string;
    lockedArgsHash: string;
    ttlSeconds: number;
    dualApprovalRequired?: boolean;
  }): Promise<{ token: string; expiresAt: string }> {
    const token = `ctok_${crypto.randomBytes(16).toString('hex')}`;
    const expiresAtMs = Date.now() + record.ttlSeconds * 1000;
    this.records.set(token, {
      requesterId: record.userId,
      toolName: record.toolName,
      lockedArgsHash: record.lockedArgsHash,
      dualApprovalRequired: Boolean(record.dualApprovalRequired),
      approved: false,
      expiresAtMs,
    });
    return { token, expiresAt: new Date(expiresAtMs).toISOString() };
  }

  /** Out-of-band server-side approval by a second authenticated reviewer (approverId !== requesterId). */
  approveL3(token: string, approverId: string): boolean {
    const rec = this.records.get(token);
    if (!rec || !rec.dualApprovalRequired || !approverId || rec.requesterId === approverId) {
      return false;
    }
    rec.approverId = approverId;
    rec.approved = true;
    return true;
  }

  async consume(input: {
    token: string;
    userId: string;
    toolName: string;
    lockedArgsHash: string;
  }): Promise<boolean> {
    const rec = this.records.get(input.token);
    if (
      !rec ||
      rec.dualApprovalRequired ||
      rec.expiresAtMs < Date.now() ||
      rec.requesterId !== input.userId ||
      rec.toolName !== input.toolName ||
      rec.lockedArgsHash !== input.lockedArgsHash
    ) {
      return false;
    }
    // Atomic single-use delete
    return this.records.delete(input.token);
  }

  async consumeDualApproval(input: {
    token: string;
    requesterId: string;
    toolName: string;
    lockedArgsHash: string;
  }): Promise<boolean> {
    const rec = this.records.get(input.token);
    if (
      !rec ||
      !rec.dualApprovalRequired ||
      rec.expiresAtMs < Date.now() ||
      rec.requesterId !== input.requesterId ||
      rec.toolName !== input.toolName ||
      rec.lockedArgsHash !== input.lockedArgsHash ||
      !rec.approved ||
      !rec.approverId ||
      rec.approverId === input.requesterId
    ) {
      return false;
    }
    return this.records.delete(input.token);
  }
}

export interface AuditLogger {
  record(entry: {
    traceId: string;
    conversationId?: string;
    userId: string;
    tenantId: string;
    toolName: string;
    riskTier: RiskTier;
    status: 'ok' | 'confirmation_required' | 'denied' | 'error';
    latencyMs: number;
    argsHash: string;
    lockedArgsHash?: string;
    confirmationTokenId?: string;
    idempotencyKey?: string;
  }): Promise<void>;
}

export interface AdapterToolConfig<TArgs extends Record<string, unknown>, TResult> {
  toolName: string;
  riskTier: RiskTier;
  requiredPermissions: readonly string[];
  maxItems?: number;
  maxBytes?: number;
  piiFields?: readonly string[];
  summaryFields?: readonly string[];
  /** L2 editable_draft_card / diff_confirm_card allowlist; non-editable fields remain locked via lockedArgsHash. */
  editableFields?: readonly string[];
  confirmationTitle?: string;
  buildConfirmationSummary?: (args: TArgs) => Record<string, unknown>;
  /** Framework-agnostic legacy invoker; receives verified caller + idempotencyKey for L2/L3 writes. */
  executeLegacy: (args: TArgs, caller: CallerContext, idempotencyKey?: string) => Promise<TResult>;
}

export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = canonicalize(v);
      }
    }
    return out;
  }
  return value;
}

export function canonicalHash(businessArgs: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(businessArgs))).digest('hex');
}

function stripControlArgs<TArgs extends Record<string, unknown>>(
  rawArgs: TArgs & { confirmationToken?: string; approvalRequestId?: string },
): Omit<TArgs, 'confirmationToken' | 'approvalRequestId'> {
  const { confirmationToken: _ignoredToken, approvalRequestId: _ignoredReq, ...businessArgs } = rawArgs;
  return businessArgs as Omit<TArgs, 'confirmationToken' | 'approvalRequestId'>;
}

function excludeKeys(obj: Record<string, unknown>, keys: ReadonlySet<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!keys.has(k)) out[k] = v;
  }
  return out;
}

function applyOutputBudget<T>(
  data: T,
  maxItems: number,
  maxBytes: number,
): { data: T | Record<string, unknown>; truncated: boolean } {
  let truncated = false;
  let working: unknown = data;

  if (Array.isArray(working) && working.length > maxItems) {
    working = working.slice(0, maxItems);
    truncated = true;
  } else if (working && typeof working === 'object' && Array.isArray((working as Record<string, unknown>).items)) {
    const items = (working as Record<string, unknown>).items as unknown[];
    if (items.length > maxItems) {
      working = { ...(working as Record<string, unknown>), items: items.slice(0, maxItems) };
      truncated = true;
    }
  }

  const serialized = JSON.stringify(working);
  if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
    return { data: working as T, truncated };
  }
  if (Array.isArray(working)) {
    const trimmed = [...working];
    while (trimmed.length > 0 && Buffer.byteLength(JSON.stringify(trimmed), 'utf8') > maxBytes) {
      trimmed.pop();
    }
    return { data: trimmed as unknown as T, truncated: true };
  }
  if (working && typeof working === 'object' && Array.isArray((working as Record<string, unknown>).items)) {
    const copy = { ...(working as Record<string, unknown>) };
    const trimmed = [...(copy.items as unknown[])];
    while (trimmed.length > 0 && Buffer.byteLength(JSON.stringify({ ...copy, items: trimmed }), 'utf8') > maxBytes) {
      trimmed.pop();
    }
    return { data: { ...copy, items: trimmed }, truncated: true };
  }
  return {
    data: {
      truncated: true,
      hint: `Response exceeded outputBudget (${maxBytes} bytes). Narrow query filters or request fewer fields.`,
    },
    truncated: true,
  };
}

function redactPii<T>(value: T, piiFields: ReadonlySet<string>): T {
  if (!value || typeof value !== 'object' || piiFields.size === 0) return value;
  if (Array.isArray(value)) return value.map((item) => redactPii(item, piiFields)) as unknown as T;
  const copy: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (piiFields.has(key) && typeof val === 'string') {
      copy[key] = val.length <= 4 ? '****' : `${val.slice(0, 2)}****${val.slice(-2)}`;
    } else {
      copy[key] = redactPii(val, piiFields);
    }
  }
  return copy as T;
}

/**
 * Fail-closed confirmation summary projection:
 * NEVER echoes raw businessArgs when summaryFields is empty and no buildConfirmationSummary is supplied.
 */
function buildSafeSummary<TArgs extends Record<string, unknown>>(
  businessArgs: Record<string, unknown>,
  config: AdapterToolConfig<TArgs, unknown>,
  piiSet: ReadonlySet<string>,
): Record<string, unknown> {
  let rawSummary: Record<string, unknown>;
  if (config.buildConfirmationSummary) {
    rawSummary = config.buildConfirmationSummary(businessArgs as TArgs);
  } else if (config.summaryFields && config.summaryFields.length > 0) {
    rawSummary = {};
    for (const field of config.summaryFields) {
      if (field in businessArgs) {
        rawSummary[field] = businessArgs[field];
      }
    }
  } else {
    rawSummary = {};
  }
  return redactPii(rawSummary, piiSet);
}

/**
 * Framework-agnostic core Adapter class.
 * Wire into NestJS/Express/Next.js/MCP handlers by extracting verified CallerContext from your auth middleware.
 */
export class LegacyApiAdapter {
  constructor(
    private readonly confirmationStore: ConfirmationStore,
    private readonly auditLogger: AuditLogger,
  ) {}

  async invoke<TArgs extends Record<string, unknown>, TResult>(
    config: AdapterToolConfig<TArgs, TResult>,
    rawArgs: TArgs & { confirmationToken?: string; approvalRequestId?: string; idempotencyKey?: string },
    caller: CallerContext | null,
  ): Promise<ToolResult<TResult>> {
    const startedAt = Date.now();
    const isMutation = config.riskTier === 'L2' || config.riskTier === 'L3';
    const piiSet = new Set(config.piiFields ?? []);
    let argsHash = 'unhashable';
    let lockedArgsHash: string | undefined;
    let confirmationTokenId: string | undefined;
    let idempotencyKey: string | undefined;
    let status: 'ok' | 'confirmation_required' | 'denied' | 'error' = 'error';

    try {
      const businessArgs = stripControlArgs(rawArgs ?? ({} as TArgs));
      argsHash = canonicalHash(businessArgs);
      const editableSet =
        config.riskTier === 'L2' && config.editableFields?.length ? new Set(config.editableFields) : new Set<string>();
      lockedArgsHash =
        editableSet.size > 0 ? canonicalHash(excludeKeys(businessArgs, editableSet)) : argsHash;

      // Stage 1: Verified OBO Auth
      if (!caller || !caller.userId || !caller.oboToken) {
        status = 'denied';
        return {
          ok: false,
          error: {
            code: 'PERMISSION_DENIED',
            message: 'Authenticated user context (OBO token) is required.',
            retryable: false,
          },
        };
      }

      // Stage 2: RBAC check (+ TODO(guard): wire row-level anti-IDOR tenant/dept ownership check per entity)
      const missingPerm = config.requiredPermissions.find((p) => !caller.permissions.includes(p));
      if (missingPerm) {
        status = 'denied';
        return {
          ok: false,
          error: {
            code: 'PERMISSION_DENIED',
            message: `Missing required permission: ${missingPerm}`,
            retryable: false,
          },
        };
      }

      // TODO(guard): Stage 3 — validate businessArgs against your JSON Schema (pageSize <= 50, enums, string lengths).

      if (isMutation) {
        const rawIdk = typeof rawArgs.idempotencyKey === 'string' ? rawArgs.idempotencyKey.trim() : '';
        idempotencyKey =
          rawIdk ||
          `idk_${crypto.createHash('sha256').update(`${caller.userId}:${config.toolName}:${argsHash}`).digest('hex').slice(0, 24)}`;

        const dualRequired = config.riskTier === 'L3';
        const token = rawArgs.confirmationToken;
        if (!token) {
          const issued = await this.confirmationStore.issue({
            userId: caller.userId,
            toolName: config.toolName,
            lockedArgsHash,
            ttlSeconds: 300,
            dualApprovalRequired: dualRequired,
          });
          confirmationTokenId = issued.token.slice(0, 12);
          status = 'confirmation_required';
          return {
            ok: false,
            error: {
              code: 'CONFIRMATION_REQUIRED',
              message: dualRequired
                ? 'This high-risk operation requires dual approval by a second authorized reviewer.'
                : 'This operation modifies business data and requires explicit user confirmation.',
              retryable: false,
              suggestedAction: dualRequired
                ? 'Submit this request for independent second-party approval (approverId !== requesterId) before retrying.'
                : 'Render the confirmation card and re-invoke with confirmationToken after user approval.',
              confirmationRequest: {
                confirmationToken: issued.token,
                expiresAt: issued.expiresAt,
                title: config.confirmationTitle ?? `Confirm ${config.toolName}`,
                summary: buildSafeSummary(businessArgs, config as AdapterToolConfig<TArgs, unknown>, piiSet),
                dualApprovalRequired: dualRequired,
                ...(editableSet.size > 0 ? { editableFields: [...editableSet] } : {}),
              },
            },
          };
        }

        confirmationTokenId = token.slice(0, 12);
        const consumed = dualRequired
          ? this.confirmationStore.consumeDualApproval
            ? await this.confirmationStore.consumeDualApproval({
                token,
                requesterId: caller.userId,
                toolName: config.toolName,
                lockedArgsHash,
              })
            : false
          : await this.confirmationStore.consume({
              token,
              userId: caller.userId,
              toolName: config.toolName,
              lockedArgsHash,
            });

        if (!consumed) {
          status = 'denied';
          return {
            ok: false,
            error: {
              code: 'PERMISSION_DENIED',
              message: dualRequired
                ? 'Dual-approval token is invalid, expired, not approved by a different reviewer, or does not match arguments.'
                : 'Confirmation token is invalid, expired, or does not match the requested parameters.',
              retryable: false,
              suggestedAction: dualRequired
                ? 'Obtain a valid independent second-party approval and retry.'
                : 'Request a fresh confirmation from the user.',
            },
          };
        }
      }

      const legacyResult = await config.executeLegacy(businessArgs as TArgs, caller, idempotencyKey);
      const safeData = redactPii(legacyResult, piiSet);
      const budgeted = applyOutputBudget(safeData, config.maxItems ?? 50, config.maxBytes ?? 16384);

      status = 'ok';
      return {
        ok: true,
        data: budgeted.data as TResult,
        ...(budgeted.truncated ? { truncated: true } : {}),
      };
    } catch {
      status = 'error';
      // Never auto-retry L2/L3 mutations on timeout/error to prevent duplicate orders or double charges.
      return {
        ok: false,
        error: {
          code: 'UPSTREAM_ERROR',
          message: 'Upstream business service failed. Check server audit logs using traceId.',
          retryable: !isMutation,
          ...(isMutation
            ? {
                suggestedAction: `Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey=${idempotencyKey ?? 'n/a'} first.`,
              }
            : {}),
        },
      };
    } finally {
      if (caller?.userId) {
        await this.auditLogger.record({
          traceId: caller.traceId,
          conversationId: caller.conversationId,
          userId: caller.userId,
          tenantId: caller.tenantId,
          toolName: config.toolName,
          riskTier: config.riskTier,
          status,
          latencyMs: Date.now() - startedAt,
          argsHash,
          lockedArgsHash,
          confirmationTokenId,
          idempotencyKey,
        });
      }
    }
  }
}
