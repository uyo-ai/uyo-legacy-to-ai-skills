"""Reference non-invasive intermediate Adapter for Python (FastAPI / FastMCP)."""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Literal, Protocol, Sequence

RiskTier = Literal["L0", "L1", "L2", "L3"]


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
        self, *, user_id: str, tool_name: str, args_hash: str, ttl_seconds: int
    ) -> tuple[str, str]: ...

    async def consume(
        self, *, token: str, user_id: str, tool_name: str, args_hash: str
    ) -> bool: ...


class AuditLogger(Protocol):
    async def record(self, entry: dict[str, Any]) -> None: ...


def canonical_args_hash(raw_args: dict[str, Any]) -> str:
    payload = {k: v for k, v in raw_args.items() if k != "confirmationToken"}
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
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
        confirmation_title: str | None = None,
        build_summary: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        started = time.monotonic()
        args_hash = canonical_args_hash(raw_args)
        status = "error"

        try:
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

            if risk_tier in ("L2", "L3"):
                token = raw_args.get("confirmationToken")
                if not isinstance(token, str) or not token.strip():
                    issued_token, expires_at = await self._confirmation_store.issue(
                        user_id=caller.user_id,
                        tool_name=tool_name,
                        args_hash=args_hash,
                        ttl_seconds=300,
                    )
                    status = "confirmation_required"
                    summary = build_summary(raw_args) if build_summary else {
                        k: v for k, v in raw_args.items() if k != "confirmationToken"
                    }
                    return {
                        "ok": False,
                        "error": {
                            "code": "CONFIRMATION_REQUIRED",
                            "message": "Explicit human confirmation is required before executing this action.",
                            "retryable": False,
                            "suggestedAction": "Display the confirmation card and retry with confirmationToken after approval.",
                            "confirmationRequest": {
                                "confirmationToken": issued_token,
                                "expiresAt": expires_at,
                                "title": confirmation_title or f"Confirm {tool_name}",
                                "summary": summary,
                            },
                        },
                    }

                ok = await self._confirmation_store.consume(
                    token=token,
                    user_id=caller.user_id,
                    tool_name=tool_name,
                    args_hash=args_hash,
                )
                if not ok:
                    status = "denied"
                    return {
                        "ok": False,
                        "error": {
                            "code": "PERMISSION_DENIED",
                            "message": "Confirmation token is invalid, expired, or does not match arguments.",
                            "retryable": False,
                        },
                    }

            business_args = {k: v for k, v in raw_args.items() if k != "confirmationToken"}
            data = await execute_legacy(business_args, caller)
            safe_data = redact_pii(data, frozenset(pii_fields))
            status = "ok"
            return {"ok": True, "data": safe_data}
        except Exception:
            status = "error"
            # Log full exception server-side with caller.trace_id; never expose raw tracebacks/SQL to LLM.
            return {
                "ok": False,
                "error": {
                    "code": "UPSTREAM_ERROR",
                    "message": "Upstream business service failed. Check server audit logs using traceId.",
                    "retryable": True,
                },
            }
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
                    }
                )
