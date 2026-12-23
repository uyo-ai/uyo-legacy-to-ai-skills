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
    argsHash: string;
    ttlSeconds: number;
    dualApprovalRequired?: boolean;
  }): Promise<{ token: string; expiresAt: string }>;
  consume(input: {
    token: string;
    userId: string;
    toolName: string;
    argsHash: string;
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
    argsHash: string;
  }): Promise<boolean>;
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
  }): Promise<void>;
}

export interface AdapterToolConfig<TArgs extends Record<string, unknown>, TResult> {
  toolName: string;
  riskTier: RiskTier;
  requiredPermissions: readonly string[];
  maxBytes?: number;
  piiFields?: readonly string[];
  summaryFields?: readonly string[];
  /** L2 editable_draft_card / diff_confirm_card allowlist; non-editable fields remain locked via lockedArgsHash. */
  editableFields?: readonly string[];
  confirmationTitle?: string;
  buildConfirmationSummary?: (args: TArgs) => Record<string, unknown>;
  executeLegacy: (args: TArgs, caller: CallerContext) => Promise<TResult>;
}

function canonicalize(value: unknown): unknown {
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

function canonicalHash(businessArgs: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(businessArgs))).digest('hex');
}

function applyOutputBudget<T>(data: T, maxBytes: number): { data: T | Record<string, unknown>; truncated: boolean } {
  const serialized = JSON.stringify(data);
  if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
    return { data, truncated: false };
  }
  if (Array.isArray(data)) {
    const trimmed = [...data];
    while (trimmed.length > 0 && Buffer.byteLength(JSON.stringify(trimmed), 'utf8') > maxBytes) {
      trimmed.pop();
    }
    return { data: trimmed as unknown as T, truncated: true };
  }
  if (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).items)) {
    const copy = { ...(data as Record<string, unknown>) };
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
    rawSummary = businessArgs;
  }
  return redactPii(rawSummary, piiSet);
}

export class LegacyApiAdapter {
  constructor(
    private readonly confirmationStore: ConfirmationStore,
    private readonly auditLogger: AuditLogger,
  ) {}

  async invoke<TArgs extends Record<string, unknown>, TResult>(
    config: AdapterToolConfig<TArgs, TResult>,
    rawArgs: TArgs & { confirmationToken?: string; approvalRequestId?: string },
    caller: CallerContext | null,
  ): Promise<ToolResult<TResult>> {
    const startedAt = Date.now();
    const businessArgs = stripControlArgs(rawArgs);
    const argsHash = canonicalHash(businessArgs);
    const editableSet =
      config.riskTier === 'L2' && config.editableFields?.length ? new Set(config.editableFields) : new Set<string>();
    const verificationHash =
      editableSet.size > 0 ? canonicalHash(excludeKeys(businessArgs, editableSet)) : argsHash;
    const isMutation = config.riskTier === 'L2' || config.riskTier === 'L3';
    const piiSet = new Set(config.piiFields ?? []);
    let status: 'ok' | 'confirmation_required' | 'denied' | 'error' = 'error';

    try {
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

      if (config.riskTier === 'L2' || config.riskTier === 'L3') {
        const dualRequired = config.riskTier === 'L3';
        const token = rawArgs.confirmationToken;
        if (!token) {
          const issued = await this.confirmationStore.issue({
            userId: caller.userId,
            toolName: config.toolName,
            argsHash: verificationHash,
            ttlSeconds: 300,
            dualApprovalRequired: dualRequired,
          });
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

        const consumed = dualRequired
          ? this.confirmationStore.consumeDualApproval
            ? await this.confirmationStore.consumeDualApproval({
                token,
                requesterId: caller.userId,
                toolName: config.toolName,
                argsHash: verificationHash,
              })
            : false
          : await this.confirmationStore.consume({
              token,
              userId: caller.userId,
              toolName: config.toolName,
              argsHash: verificationHash,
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

      const legacyResult = await config.executeLegacy(businessArgs as TArgs, caller);
      const safeData = redactPii(legacyResult, piiSet);
      const maxBytes = config.maxBytes ?? 16384;
      const budgeted = applyOutputBudget(safeData, maxBytes);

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
                suggestedAction:
                  'Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey first.',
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
        });
      }
    }
  }
}
