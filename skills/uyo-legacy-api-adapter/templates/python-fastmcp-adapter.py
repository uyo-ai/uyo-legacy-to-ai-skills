"""Reference non-invasive intermediate Adapter for Python (FastAPI / FastMCP)."""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Literal, Protocol, Sequence

RiskTier = Literal["L0", "L1", "L2", "L3"]
CONTROL_ARG_KEYS = frozenset({"confirmationToken", "approvalRequestId"})


@dataclass(frozen=True)
class CallerContext:
    user_id: str
    tenant_id: str
    permissions: frozenset[str]
    obo_token: str
    trace_id: str
    department_id: str | None = None
    conversation_id: str | None = None


class ConfirmationStore(Protocol):
    async def issue(
        self,
        *,
        user_id: str,
        tool_name: str,
        args_hash: str,
        ttl_seconds: int,
        dual_approval_required: bool = False,
    ) -> tuple[str, str]: ...

    async def consume(
        self, *, token: str, user_id: str, tool_name: str, args_hash: str
    ) -> bool: ...

    async def consume_dual_approval(
        self, *, token: str, requester_id: str, tool_name: str, args_hash: str
    ) -> bool:
        """Verify server-side approval record where approver_id != requester_id."""
        ...


class AuditLogger(Protocol):
    async def record(self, entry: dict[str, Any]) -> None: ...


def strip_control_args(raw_args: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in raw_args.items() if k not in CONTROL_ARG_KEYS}


def canonical_args_hash(business_args: dict[str, Any]) -> str:
    encoded = json.dumps(business_args, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def redact_pii(value: Any, pii_fields: frozenset[str]) -> Any:
    if not pii_fields:
        return value
    if isinstance(value, list):
        return [redact_pii(item, pii_fields) for item in value]
    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for key, val in value.items():
            if key in pii_fields and isinstance(val, str):
                result[key] = "****" if len(val) <= 4 else f"{val[:2]}****{val[-2:]}"
            else:
                result[key] = redact_pii(val, pii_fields)
        return result
    return value


def build_safe_summary(
    business_args: dict[str, Any],
    summary_fields: Sequence[str],
    pii_fields: frozenset[str],
    build_summary: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Fail-closed summary projection: never echoes raw business_args when summary_fields is empty."""
    if build_summary is not None:
        raw_summary = build_summary(business_args)
    elif summary_fields:
        raw_summary = {k: business_args[k] for k in summary_fields if k in business_args}
    else:
        raw_summary = {}
    return redact_pii(raw_summary, pii_fields)


class LegacyApiAdapter:
    def __init__(self, confirmation_store: ConfirmationStore, audit_logger: AuditLogger) -> None:
        self._confirmation_store = confirmation_store
        self._audit_logger = audit_logger

    async def invoke(
        self,
        *,
        tool_name: str,
        risk_tier: RiskTier,
        required_permissions: Sequence[str],
        raw_args: dict[str, Any],
        caller: CallerContext | None,
        execute_legacy: Callable[[dict[str, Any], CallerContext], Awaitable[Any]],
        pii_fields: Sequence[str] = (),
        summary_fields: Sequence[str] = (),
        editable_fields: Sequence[str] = (),
        confirmation_title: str | None = None,
        build_summary: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        started = time.monotonic()
        is_mutation = risk_tier in ("L2", "L3")
        pii_set = frozenset(pii_fields)
        args_hash = "unhashable"
        locked_args_hash: str | None = None
        confirmation_token_id: str | None = None
        idempotency_key: str | None = None
        status = "error"

        try:
            business_args = strip_control_args(raw_args)
            args_hash = canonical_args_hash(business_args)
            editable_set = frozenset(editable_fields) if risk_tier == "L2" else frozenset()
            locked_args_hash = (
                canonical_args_hash({k: v for k, v in business_args.items() if k not in editable_set})
                if editable_set
                else args_hash
            )

            if not caller or not caller.user_id or not caller.obo_token:
                status = "denied"
                return {
                    "ok": False,
                    "error": {
                        "code": "PERMISSION_DENIED",
                        "message": "Authenticated OBO user context is required.",
                        "retryable": False,
                    },
                }

            # Stage 2: RBAC (+ TODO(guard): wire row-level anti-IDOR tenant/dept ownership check per entity)
            missing = [p for p in required_permissions if p not in caller.permissions]
            if missing:
                status = "denied"
                return {
                    "ok": False,
                    "error": {
                        "code": "PERMISSION_DENIED",
                        "message": f"Missing required permission: {missing[0]}",
                        "retryable": False,
                    },
                }

            # TODO(guard): Stage 3 — validate business_args against JSON Schema (pageSize <= 50, enums, max lengths).

            if is_mutation:
                raw_idk = raw_args.get("idempotencyKey")
                idempotency_key = (
                    raw_idk.strip()
                    if isinstance(raw_idk, str) and raw_idk.strip()
                    else "idk_" + hashlib.sha256(f"{caller.user_id}:{tool_name}:{args_hash}".encode("utf-8")).hexdigest()[:24]
                )
                business_args["idempotencyKey"] = idempotency_key

                dual_required = risk_tier == "L3"
                token = raw_args.get("confirmationToken")
                if not isinstance(token, str) or not token.strip():
                    issued_token, expires_at = await self._confirmation_store.issue(
                        user_id=caller.user_id,
                        tool_name=tool_name,
                        args_hash=locked_args_hash,
                        ttl_seconds=300,
                        dual_approval_required=dual_required,
                    )
                    confirmation_token_id = issued_token[:12]
                    status = "confirmation_required"
                    summary = build_safe_summary(business_args, summary_fields, pii_set, build_summary)
                    return {
                        "ok": False,
                        "error": {
                            "code": "CONFIRMATION_REQUIRED",
                            "message": (
                                "Dual approval by a different authorized reviewer is required for this high-risk action."
                                if dual_required
                                else "Explicit human confirmation is required before executing this action."
                            ),
                            "retryable": False,
                            "suggestedAction": (
                                "Obtain independent second-party approval (approver_id != requester_id) before retrying."
                                if dual_required
                                else "Display the confirmation card and retry with confirmationToken after approval."
                            ),
                            "confirmationRequest": {
                                "confirmationToken": issued_token,
                                "expiresAt": expires_at,
                                "title": confirmation_title or f"Confirm {tool_name}",
                                "summary": summary,
                                "dualApprovalRequired": dual_required,
                                **({"editableFields": sorted(editable_set)} if editable_set else {}),
                            },
                        },
                    }

                confirmation_token_id = token[:12]
                if dual_required:
                    ok = await self._confirmation_store.consume_dual_approval(
                        token=token,
                        requester_id=caller.user_id,
                        tool_name=tool_name,
                        args_hash=locked_args_hash,
                    )
                else:
                    ok = await self._confirmation_store.consume(
                        token=token,
                        user_id=caller.user_id,
                        tool_name=tool_name,
                        args_hash=locked_args_hash,
                    )
                if not ok:
                    status = "denied"
                    return {
                        "ok": False,
                        "error": {
                            "code": "PERMISSION_DENIED",
                            "message": (
                                "Dual-approval token is invalid, expired, self-approved, or does not match arguments."
                                if dual_required
                                else "Confirmation token is invalid, expired, or does not match arguments."
                            ),
                            "retryable": False,
                        },
                    }

            data = await execute_legacy(business_args, caller)
            safe_data = redact_pii(data, pii_set)
            # TODO(guard): Stage 7 — enforce maxItems (<= 50) & maxBytes (<= 32768) output budget before returning.
            status = "ok"
            return {"ok": True, "data": safe_data}
        except Exception:
            status = "error"
            # Log full exception server-side with caller.trace_id; never expose raw tracebacks/SQL to LLM.
            # Never auto-retry L2/L3 mutations on timeout/error to prevent duplicate orders or double charges.
            err: dict[str, Any] = {
                "code": "UPSTREAM_ERROR",
                "message": "Upstream business service failed. Check server audit logs using traceId.",
                "retryable": not is_mutation,
            }
            if is_mutation:
                err["suggestedAction"] = (
                    f"Do NOT auto-retry this write operation. Query latest record status or reconcile with idempotencyKey={idempotency_key} first."
                )
            return {"ok": False, "error": err}
        finally:
            if caller and caller.user_id:
                await self._audit_logger.record(
                    {
                        "traceId": caller.trace_id,
                        "conversationId": caller.conversation_id,
                        "userId": caller.user_id,
                        "tenantId": caller.tenant_id,
                        "toolName": tool_name,
                        "riskTier": risk_tier,
                        "status": status,
                        "latencyMs": int((time.monotonic() - started) * 1000),
                        "argsHash": args_hash,
                        "lockedArgsHash": locked_args_hash,
                        "confirmationTokenId": confirmation_token_id,
                        "idempotencyKey": idempotency_key,
                    }
                )
