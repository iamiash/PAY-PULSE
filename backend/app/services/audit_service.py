"""Append-only audit trail. Never commits on its own — participates in the caller's transaction."""
from __future__ import annotations

import json
from typing import Any, Dict

from fastapi import Request
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.db.models import AuditLog, User
from app.db.models.audit import AuditStatus

_SENSITIVE = {
    "password", "new_password", "current_password", "confirm_password", "hashed_password",
    "cvc", "card_number", "account_number", "mobile_number", "routing_number",
    "access_token", "refresh_token", "token", "reset_token", "secret", "totp_secret_enc", "backup_codes_hash",
}


def redact(data: Any) -> Any:
    if isinstance(data, dict):
        return {k: ("[REDACTED]" if k.lower() in _SENSITIVE else redact(v)) for k, v in data.items()}
    if isinstance(data, list):
        return [redact(v) for v in data]
    return data


def _dump(data: Dict[str, Any] | None) -> str | None:
    if not data:
        return None
    try:
        return json.dumps(redact(data), default=str, ensure_ascii=False)
    except Exception:
        return json.dumps({"_repr": str(data)[:500]})


def record_audit(
    db: Session,
    *,
    action: str,
    resource_type: str,
    actor: User | None = None,
    target_user_id: int | None = None,
    resource_id: Any | None = None,
    status: AuditStatus = AuditStatus.SUCCESS,
    request: Request | None = None,
    before: Dict[str, Any] | None = None,
    after: Dict[str, Any] | None = None,
    metadata: Dict[str, Any] | None = None,
) -> AuditLog:
    entry = AuditLog(
        request_id=getattr(request.state, "request_id", None) if request else None,
        actor_user_id=actor.id if actor else None,
        actor_role=(actor.role.value if actor and hasattr(actor.role, "value") else (actor.role if actor else None)),
        target_user_id=target_user_id if target_user_id is not None else (actor.id if actor else None),
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id) if resource_id is not None else None,
        status=status,
        ip_address=getattr(request.state, "client_ip", None) if request else None,
        user_agent=(request.headers.get("user-agent", "")[:255] if request else None),
        http_method=request.method if request else None,
        path=str(request.url.path)[:255] if request else None,
        before_json=_dump(before),
        after_json=_dump(after),
        metadata_json=_dump(metadata),
        created_at=utcnow(),
    )
    db.add(entry)
    return entry


def snapshot(obj: Any, fields: tuple) -> Dict[str, Any]:
    out = {}
    for f in fields:
        v = getattr(obj, f, None)
        out[f] = v.value if v is not None and hasattr(v, "value") else v
    return out
