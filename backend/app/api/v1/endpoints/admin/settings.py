"""Admin system settings — read, update, reset, SMTP test."""
from __future__ import annotations

from typing import List

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import require_admin, require_super_admin
from app.core.events import publish
from app.core.exceptions import AppError, ForbiddenError, NotFoundError
from app.db.database import get_db
from app.db.models import User
from app.db.models.user import UserRole
from app.db.schemas import Message, SystemSettingOut, SystemSettingsUpdate
from app.services import settings_service
from app.services.audit_service import record_audit
from app.services.email_service import email_service

router = APIRouter(dependencies=[Depends(require_admin)])

# ================================================================== SETTINGS
def _setting_out(r) -> SystemSettingOut:
    from app.services.settings_service import _cast
    return SystemSettingOut(key=r.key, value=_cast(r.value, r.value_type.value if hasattr(r.value_type, "value") else r.value_type), value_type=(r.value_type.value if hasattr(r.value_type, "value") else r.value_type),
                            group=r.group, label=r.label, description=r.description, is_public=r.is_public, is_editable=r.is_editable, updated_at=r.updated_at)


@router.get("/settings", response_model=List[SystemSettingOut])
@router.get("/system-settings", response_model=List[SystemSettingOut], include_in_schema=False)
def get_system_settings(db: Session = Depends(get_db)):
    return [_setting_out(r) for r in settings_service.rows(db)]


@router.patch("/settings", response_model=List[SystemSettingOut])
@router.put("/settings", response_model=List[SystemSettingOut], include_in_schema=False)
@router.post("/system-settings", response_model=List[SystemSettingOut], include_in_schema=False)
def update_system_settings(body: SystemSettingsUpdate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    if actor.role != UserRole.SUPER_ADMIN and any(k.startswith(("auth.", "limits.", "email.")) for k in body.values):
        raise ForbiddenError("Only a super-admin can change security, e-mail or limit settings.", code="insufficient_role")
    changed = settings_service.update_many(db, body.values, actor.id)
    if changed:
        record_audit(db, action="SYSTEM_SETTINGS_UPDATED", resource_type="SYSTEM_SETTING", actor=actor, request=request, after=changed)
        db.commit()
        publish("settings.changed", payload={"keys": list(changed.keys())})
    return [_setting_out(r) for r in settings_service.rows(db)]


@router.post("/settings/reset/{key}", response_model=SystemSettingOut, dependencies=[Depends(require_super_admin)])
def reset_setting(key: str, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    if key not in settings_service.DEFAULTS:
        raise NotFoundError("Unknown setting.")
    settings_service.update_many(db, {key: settings_service.DEFAULTS[key][0]}, actor.id)
    record_audit(db, action="SYSTEM_SETTING_RESET", resource_type="SYSTEM_SETTING", actor=actor, resource_id=key, request=request)
    db.commit()
    publish("settings.changed", payload={"keys": [key]})
    return next(_setting_out(r) for r in settings_service.rows(db) if r.key == key)


@router.post("/settings/test-email", response_model=Message)
def test_email(request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    res = email_service.send_broadcast(actor.email, actor.full_name, "PAY-PULSE test e-mail", "If you're reading this, SMTP is configured correctly.", None)
    record_audit(db, action="SYSTEM_TEST_EMAIL", resource_type="SYSTEM_SETTING", actor=actor, request=request, metadata={"delivery": res.delivery, "ok": res.ok})
    db.commit()
    if not res.ok:
        raise AppError(f"E-mail delivery failed ({res.delivery}). Check SMTP settings.", code="email_failed", status_code=502)
    return Message(message=f"Test e-mail sent via {res.delivery} to {actor.email}.")