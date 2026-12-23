<?php

declare(strict_types=1);

namespace App\Ai\Adapter;

use Closure;
use Throwable;

/**
 * Reference non-invasive intermediate Adapter for PHP 8.1+ (Laravel / Symfony / ThinkPHP).
 * Enforces OBO auth, RBAC, recursive canonical SHA-256 argsHash, summaryFields + PII redaction,
 * L2 single-use confirmation tokens, L3 independent dual approval (approverId !== requesterId),
 * sanitized upstream errors, and structured audit logging.
 */
final class CallerContext
{
    /**
     * @param list<string> $permissions
     */
    public function __construct(
        public readonly string $userId,
        public readonly string $tenantId,
        public readonly array $permissions,
        public readonly string $oboToken,
        public readonly string $traceId,
        public readonly ?string $departmentId = null,
        public readonly ?string $conversationId = null,
    ) {}
}

interface ConfirmationTokenStore
{
    /**
     * @return array{token: string, expiresAt: string}
     */
    public function issue(
        string $requesterId,
        string $toolName,
        string $argsHash,
        int $ttlSeconds,
        bool $dualApprovalRequired = false,
    ): array;

    /** Atomic L2 single-user verify and consume. */
    public function consume(string $token, string $requesterId, string $toolName, string $argsHash): bool;

    /**
     * Atomic L3 dual-approval verify and consume.
     * Store MUST verify an independent server-side approval record where
     * approverId !== requesterId (never trust LLM-supplied approverId).
     */
    public function consumeDualApproval(string $token, string $requesterId, string $toolName, string $argsHash): bool;
}

interface AuditLogger
{
    /** @param array<string, mixed> $entry */
    public function record(array $entry): void;
}

final class LegacyApiAdapter
{
    private const CONTROL_KEYS = ['confirmationToken', 'approvalRequestId'];

    public function __construct(
        private readonly ConfirmationTokenStore $confirmationStore,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @param array{
     *   toolName: string,
     *   riskTier: 'L0'|'L1'|'L2'|'L3',
     *   requiredPermissions: list<string>,
     *   summaryFields?: list<string>,
     *   editableFields?: list<string>,
     *   piiFields?: list<string>,
     *   confirmationTitle?: string,
     *   executeLegacy: Closure(array<string, mixed>, CallerContext): mixed
     * } $spec
     * @param array<string, mixed> $rawArgs
     * @return array<string, mixed>
     */
    public function invoke(array $spec, array $rawArgs, ?CallerContext $caller): array
    {
        $startedAt = microtime(true);
        $tier = $spec['riskTier'];
        $isMutation = ($tier === 'L2' || $tier === 'L3');
        $piiFields = array_flip($spec['piiFields'] ?? []);
        $argsHash = 'unhashable';
        $lockedArgsHash = null;
        $confirmationTokenId = null;
        $idempotencyKey = null;
        $status = 'error';

        try {
            $businessArgs = self::stripControlArgs($rawArgs);
            $argsHash = self::canonicalArgsHash($businessArgs);
            $editableFields = ($tier === 'L2' && !empty($spec['editableFields']))
                ? array_values($spec['editableFields'])
                : [];
            $editableSet = array_flip($editableFields);
            $lockedArgsHash = $editableSet !== []
                ? self::canonicalArgsHash(array_diff_key($businessArgs, $editableSet))
                : $argsHash;

            if ($caller === null || $caller->userId === '' || $caller->oboToken === '') {
                $status = 'denied';
                return [
                    'ok' => false,
                    'error' => [
                        'code' => 'PERMISSION_DENIED',
                        'message' => 'Authenticated OBO user context is required.',
                        'retryable' => false,
                    ],
                ];
            }

            // Stage 2: RBAC (+ TODO(guard): wire row-level anti-IDOR tenant/dept ownership check per entity)
            $callerPermSet = array_flip($caller->permissions);
            foreach ($spec['requiredPermissions'] as $perm) {
                if (!isset($callerPermSet[$perm])) {
                    $status = 'denied';
                    return [
                        'ok' => false,
                        'error' => [
                            'code' => 'PERMISSION_DENIED',
                            'message' => "Missing required permission: {$perm}",
                            'retryable' => false,
                        ],
                    ];
                }
            }

            // TODO(guard): Stage 3 — validate $businessArgs against JSON Schema (pageSize <= 50, enums, max lengths).

            if ($isMutation) {
                $rawIdk = isset($rawArgs['idempotencyKey']) && is_string($rawArgs['idempotencyKey'])
                    ? trim($rawArgs['idempotencyKey'])
                    : '';
                $idempotencyKey = $rawIdk !== ''
                    ? $rawIdk
                    : 'idk_' . substr(hash('sha256', "{$caller->userId}:{$spec['toolName']}:{$argsHash}"), 0, 24);
                $businessArgs['idempotencyKey'] = $idempotencyKey;

                $dualRequired = ($tier === 'L3');
                $token = isset($rawArgs['confirmationToken']) && is_string($rawArgs['confirmationToken'])
                    ? trim($rawArgs['confirmationToken'])
                    : '';

                if ($token === '') {
                    $issued = $this->confirmationStore->issue(
                        $caller->userId,
                        $spec['toolName'],
                        $lockedArgsHash,
                        300,
                        $dualRequired,
                    );
                    $confirmationTokenId = substr($issued['token'], 0, 12);
                    $summary = self::buildSafeSummary(
                        $businessArgs,
                        $spec['summaryFields'] ?? [],
                        $piiFields,
                    );
                    $status = 'confirmation_required';

                    $confirmReq = [
                        'confirmationToken' => $issued['token'],
                        'expiresAt' => $issued['expiresAt'],
                        'title' => $spec['confirmationTitle'] ?? ('Confirm ' . $spec['toolName']),
                        'summary' => $summary,
                        'dualApprovalRequired' => $dualRequired,
                    ];
                    if ($editableFields !== []) {
                        $confirmReq['editableFields'] = $editableFields;
                    }

                    return [
                        'ok' => false,
                        'error' => [
                            'code' => 'CONFIRMATION_REQUIRED',
                            'message' => $dualRequired
                                ? 'Dual approval by a different authorized reviewer is required for this high-risk action.'
                                : 'Explicit user confirmation is required before executing this mutation.',
                            'retryable' => false,
                            'suggestedAction' => $dualRequired
                                ? 'Route this confirmationToken to an independent approver (approverId != requesterId) before retrying.'
                                : 'Display the confirmation card and retry with confirmationToken after approval.',
                            'confirmationRequest' => $confirmReq,
                        ],
                    ];
                }

                $confirmationTokenId = substr($token, 0, 12);
                $consumed = $dualRequired
                    ? $this->confirmationStore->consumeDualApproval($token, $caller->userId, $spec['toolName'], $lockedArgsHash)
                    : $this->confirmationStore->consume($token, $caller->userId, $spec['toolName'], $lockedArgsHash);

                if (!$consumed) {
                    $status = 'denied';
                    return [
                        'ok' => false,
                        'error' => [
                            'code' => 'PERMISSION_DENIED',
                            'message' => $dualRequired
                                ? 'Dual-approval token is invalid, expired, self-approved, or mismatched.'
                                : 'Confirmation token is invalid, expired, or does not match arguments.',
                            'retryable' => false,
                        ],
                    ];
                }
            }

            $data = ($spec['executeLegacy'])($businessArgs, $caller);
            $safeData = self::redactPii($data, $piiFields);
            // TODO(guard): Stage 7 — enforce maxItems (<= 50) & maxBytes (<= 32768) output budget before returning.
            $status = 'ok';

            return ['ok' => true, 'data' => $safeData];
        } catch (Throwable) {
            $status = 'error';
            // Log full exception server-side with $caller->traceId; never leak raw SQL/stack traces to the LLM.
            // Never auto-retry L2/L3 mutations on timeout/error to prevent duplicate orders or double charges.
            $error = [
                'code' => 'UPSTREAM_ERROR',
                'message' => 'Upstream business service failed. Check server audit logs using traceId.',
                'retryable' => !$isMutation,
            ];
            if ($isMutation) {
                $error['suggestedAction'] = "Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey={$idempotencyKey} first.";
            }
            return ['ok' => false, 'error' => $error];
        } finally {
            if ($caller !== null && $caller->userId !== '') {
                $this->auditLogger->record([
                    'traceId' => $caller->traceId,
                    'conversationId' => $caller->conversationId,
                    'userId' => $caller->userId,
                    'tenantId' => $caller->tenantId,
                    'toolName' => $spec['toolName'],
                    'riskTier' => $spec['riskTier'],
                    'status' => $status,
                    'latencyMs' => (int) round((microtime(true) - $startedAt) * 1000),
                    'argsHash' => $argsHash,
                    'lockedArgsHash' => $lockedArgsHash,
                    'confirmationTokenId' => $confirmationTokenId,
                    'idempotencyKey' => $idempotencyKey,
                ]);
            }
        }
    }

    /**
     * @param array<string, mixed> $rawArgs
     * @return array<string, mixed>
     */
    private static function stripControlArgs(array $rawArgs): array
    {
        $filtered = [];
        foreach ($rawArgs as $key => $value) {
            if (in_array((string) $key, self::CONTROL_KEYS, true)) {
                continue;
            }
            $filtered[$key] = $value;
        }
        return $filtered;
    }

    /**
     * Fail-closed summary projection: never echoes raw businessArgs when summaryFields is empty.
     *
     * @param array<string, mixed> $businessArgs
     * @param list<string> $summaryFields
     * @param array<string, int> $piiFieldSet
     * @return array<string, mixed>
     */
    private static function buildSafeSummary(array $businessArgs, array $summaryFields, array $piiFieldSet): array
    {
        $projected = [];
        foreach ($summaryFields as $field) {
            if (array_key_exists($field, $businessArgs)) {
                $projected[$field] = $businessArgs[$field];
            }
        }
        /** @var array<string, mixed> $redacted */
        $redacted = self::redactPii($projected, $piiFieldSet);
        return $redacted;
    }

    /**
     * @param array<string, int> $piiFieldSet
     */
    private static function redactPii(mixed $value, array $piiFieldSet): mixed
    {
        if ($piiFieldSet === [] || !is_array($value)) {
            return $value;
        }
        $out = [];
        foreach ($value as $k => $v) {
            if (is_string($k) && isset($piiFieldSet[$k]) && is_string($v)) {
                $len = mb_strlen($v, 'UTF-8');
                $out[$k] = $len <= 4
                    ? '****'
                    : mb_substr($v, 0, 2, 'UTF-8') . '****' . mb_substr($v, -2, null, 'UTF-8');
            } else {
                $out[$k] = self::redactPii($v, $piiFieldSet);
            }
        }
        return $out;
    }

    /**
     * Recursive deterministic canonical JSON + SHA-256 hashing.
     *
     * @param array<string, mixed> $businessArgs
     */
    public static function canonicalArgsHash(array $businessArgs): string
    {
        $normalized = self::canonicalize($businessArgs);
        $json = json_encode($normalized, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        return hash('sha256', $json);
    }

    private static function canonicalize(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }
        if (array_is_list($value)) {
            return array_map(static fn (mixed $item): mixed => self::canonicalize($item), $value);
        }
        ksort($value, SORT_STRING);
        $out = [];
        foreach ($value as $k => $v) {
            $out[$k] = self::canonicalize($v);
        }
        return $out;
    }
}
