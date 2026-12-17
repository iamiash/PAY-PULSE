"""Admin security — metrics, event triage, session inventory."""
from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import page_params, require_admin
from app.core.events import publish
from app.core.exceptions import NotFoundError
from app.core.security import utcnow
from app.db.database import get_db
from app.db.models import RefreshSession, SecurityEvent, User
from app.db.models.user import AccountStatus, UserRole
from app.db.schemas import (
    Message,
    Page,
    PageParams,
    ResolveSecurityReq,
    SecurityEventOut,
    SecurityMetrics,
)
from app.services.audit_service import record_audit

from ._common import _sec_out

router = APIRouter(dependencies=[Depends(require_admin)])

# ================================================================== SECURITY
@router.get("/security/metrics", response_model=SecurityMetrics)
@router.get("/security", response_model=SecurityMetrics, include_in_schema=False)
def security_metrics(db: Session = Depends(get_db)):
    now = utcnow()
    d1 = now - timedelta(hours=24)
    top_ips = [{"ip": ip, "count": n} for ip, n in db.query(SecurityEvent.ip_address, func.count(SecurityEvent.id)).filter(SecurityEvent.created_at >= now - timedelta(days=7), SecurityEvent.ip_address.isnot(None)).group_by(SecurityEvent.ip_address).order_by(func.count(SecurityEvent.id).desc()).limit(8).all()]
    by_type = [{"type": t, "count": n} for t, n in db.query(SecurityEvent.event_type, func.count(SecurityEvent.id)).filter(SecurityEvent.created_at >= now - timedelta(days=30)).group_by(SecurityEvent.event_type).order_by(func.count(SecurityEvent.id).desc()).all()]
    admins = db.query(User).filter(User.role.in_([UserRole.ADMIN, UserRole.SUPER_ADMIN]), User.deleted_at.is_(None))
    return SecurityMetrics(
        open_events=db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.resolved.is_(False)).scalar() or 0,
        critical_open=db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.resolved.is_(False), SecurityEvent.severity.in_(["HIGH", "CRITICAL"])).scalar() or 0,
        failed_logins_24h=db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.event_type == "LOGIN_FAILED", SecurityEvent.created_at >= d1).scalar() or 0,
        locked_accounts=db.query(func.count(User.id)).filter(User.locked_until > now).scalar() or 0,
        suspended_accounts=db.query(func.count(User.id)).filter(User.account_status == AccountStatus.SUSPENDED).scalar() or 0,
        banned_accounts=db.query(func.count(User.id)).filter(User.account_status == AccountStatus.BANNED).scalar() or 0,
        active_sessions=db.query(func.count(RefreshSession.id)).filter(RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now).scalar() or 0,
        mfa_enabled_admins=admins.filter(User.mfa_enabled.is_(True)).count(), admins_total=admins.count(), top_ips=top_ips, by_type=by_type)


@router.get("/security/events", response_model=Page[SecurityEventOut])
def security_events(p: PageParams = Depends(page_params), severity: str | None = None, event_type: str | None = None, resolved: bool | None = None, user_id: int | None = None, db: Session = Depends(get_db)):
    q = db.query(SecurityEvent)
    if severity and severity != "all":
        q = q.filter(SecurityEvent.severity == severity.upper())
    if event_type and event_type != "all":
        q = q.filter(SecurityEvent.event_type == event_type)
    if resolved is not None:
        q = q.filter(SecurityEvent.resolved.is_(resolved))
    if user_id:
        q = q.filter(SecurityEvent.user_id == user_id)
    if p.q:
        like = f"%{p.q}%"
        q = q.filter(or_(SecurityEvent.description.ilike(like), SecurityEvent.identifier_attempted.ilike(like), SecurityEvent.ip_address.ilike(like), SecurityEvent.event_type.ilike(like)))
    total = q.count()
    rows = q.order_by(SecurityEvent.created_at.desc()).offset(p.offset).limit(p.page_size).all()
    return Page[SecurityEventOut].build([_sec_out(e) for e in rows], total, p.page, p.page_size)


@router.post("/security/events/{event_id}/resolve", response_model=SecurityEventOut)
def resolve_event(event_id: int, body: ResolveSecurityReq, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    e = db.query(SecurityEvent).filter(SecurityEvent.id == event_id).first()
    if not e:
        raise NotFoundError("Event not found.")
    e.resolved, e.resolved_at, e.resolved_by_user_id, e.resolution_note = True, utcnow(), actor.id, body.note
    record_audit(db, action="SECURITY_EVENT_RESOLVED", resource_type="SECURITY_EVENT", actor=actor, resource_id=e.id, request=request, metadata={"note": body.note})
    db.commit()
    publish("security.event", payload={"id": e.id, "resolved": True}, admin_only=True)
    return _sec_out(e)


@router.post("/security/events/resolve-all", response_model=Message)
def resolve_all(request: Request, severity: str | None = None, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    q = db.query(SecurityEvent).filter(SecurityEvent.resolved.is_(False))
    if severity:
        q = q.filter(SecurityEvent.severity == severity.upper())
    n = q.update({"resolved": True, "resolved_at": utcnow(), "resolved_by_user_id": actor.id, "resolution_note": "Bulk resolved"})
    record_audit(db, action="SECURITY_EVENTS_BULK_RESOLVED", resource_type="SECURITY_EVENT", actor=actor, request=request, metadata={"count": n})
    db.commit()
    publish("security.event", payload={"bulk": n}, admin_only=True)
    return Message(message=f"{n} event(s) resolved.")


@router.get("/security/sessions")
def all_sessions(p: PageParams = Depends(page_params), admin_only: bool = False, db: Session = Depends(get_db)):
    now = utcnow()
    q = db.query(RefreshSession).options(joinedload(RefreshSession.user)).filter(RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now)
    if admin_only:
        q = q.filter(RefreshSession.is_admin_session.is_(True))
    total = q.count()
    rows = q.order_by(RefreshSession.last_used_at.desc().nullslast()).offset(p.offset).limit(p.page_size).all()
    items = [{"session_id": s.session_id, "user_id": s.user.id, "user_public_id": s.user.public_id, "user_name": s.user.full_name, "role": s.user.role.value, "device": s.device_label, "ip": s.ip_address,
              "created_at": s.created_at, "last_used_at": s.last_used_at, "expires_at": s.expires_at, "is_admin_session": s.is_admin_session} for s in rows]
    return Page[dict].build(items, total, p.page, p.page_size)