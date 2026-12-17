"""Admin broadcasts — audience targeting, delivery, lifecycle."""
from __future__ import annotations

from datetime import timedelta
from typing import List

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.events import publish
from app.core.exceptions import NotFoundError
from app.core.security import utcnow
from app.db.database import get_db
from app.db.models import Broadcast, BroadcastReceipt, Notification, User
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.platform import BroadcastAudience
from app.db.models.user import AccountStatus, UserRole
from app.db.schemas import BroadcastCreate, BroadcastOut, Message
from app.services.audit_service import record_audit
from app.services.email_service import email_service
from app.services.notification_service import notify

router = APIRouter(dependencies=[Depends(require_admin)])

# ================================================================ BROADCASTS
def _audience_query(db: Session, audience: str):
    q = db.query(User).filter(User.deleted_at.is_(None), User.account_status.notin_([AccountStatus.BANNED, AccountStatus.DELETED]))
    if audience == "users":
        q = q.filter(User.role == UserRole.USER)
    elif audience == "admins":
        q = q.filter(User.role.in_([UserRole.ADMIN, UserRole.SUPER_ADMIN]))
    elif audience == "active":
        q = q.filter(User.last_seen_at >= utcnow() - timedelta(days=30))
    elif audience == "unverified":
        q = q.filter(User.email_verified.is_(False))
    return q


def deliver_broadcast(db: Session, b: Broadcast) -> int:
    recipients = _audience_query(db, b.audience.value if hasattr(b.audience, "value") else b.audience).all()
    now = utcnow()
    n = 0
    for u in recipients:
        if db.query(BroadcastReceipt.id).filter_by(broadcast_id=b.id, user_id=u.id).first():
            continue
        db.add(BroadcastReceipt(broadcast_id=b.id, user_id=u.id, delivered_at=now))
        notify(db, u, title=b.title, message=b.message, category=NotificationCategory.SYSTEM, priority=NotificationPriority.HIGH if b.severity in ("warning", "danger") else NotificationPriority.NORMAL,
               action_url=b.action_url, dedupe_key=f"broadcast:{b.id}", respect_inapp_pref=False)
        if b.send_email and (u.notification_preference is None or u.notification_preference.email_broadcasts):
            email_service.send_broadcast(u.email, u.full_name, b.title, b.message, b.action_url)
        n += 1
    b.sent_at, b.recipient_count = now, n
    return n


def _bc_out(db: Session, b: Broadcast) -> BroadcastOut:
    o = BroadcastOut.model_validate(b)
    o.audience = b.audience.value if hasattr(b.audience, "value") else b.audience
    o.read_count = db.query(func.count(BroadcastReceipt.id)).filter(BroadcastReceipt.broadcast_id == b.id, BroadcastReceipt.read_at.isnot(None)).scalar() or 0
    creator = db.query(User.full_name).filter(User.id == b.created_by_user_id).scalar() if b.created_by_user_id else None
    o.created_by_name = creator
    return o


@router.get("/broadcasts", response_model=List[BroadcastOut])
@router.get("/notifications", response_model=List[BroadcastOut], include_in_schema=False)
def list_broadcasts(limit: int = Query(50, le=200), db: Session = Depends(get_db)):
    return [_bc_out(db, b) for b in db.query(Broadcast).order_by(Broadcast.created_at.desc()).limit(limit).all()]


@router.get("/broadcasts/audience-count")
def audience_count(audience: str = "all", db: Session = Depends(get_db)):
    return {"audience": audience, "count": _audience_query(db, audience).count()}


@router.post("/broadcasts", response_model=BroadcastOut, status_code=201)
@router.post("/notifications/broadcast", response_model=BroadcastOut, status_code=201, include_in_schema=False)
def create_broadcast(body: BroadcastCreate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    b = Broadcast(title=body.title.strip(), message=body.message.strip(), audience=BroadcastAudience(body.audience), severity=body.severity, action_url=body.action_url, send_email=body.send_email,
                  scheduled_for=body.scheduled_for, expires_at=body.expires_at, is_pinned=body.is_pinned, created_by_user_id=actor.id)
    db.add(b)
    db.flush()
    now = utcnow()
    if not body.scheduled_for or body.scheduled_for <= now:
        deliver_broadcast(db, b)
    record_audit(db, action="BROADCAST_CREATED", resource_type="BROADCAST", actor=actor, resource_id=b.id, request=request, after={"title": b.title, "audience": body.audience, "recipients": b.recipient_count})
    db.commit()
    publish("broadcast.sent", payload={"id": b.id, "title": b.title}, admin_only=True)
    return _bc_out(db, b)


@router.delete("/broadcasts/{bid}", response_model=Message)
def delete_broadcast(bid: int, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    b = db.query(Broadcast).filter(Broadcast.id == bid).first()
    if not b:
        raise NotFoundError("Broadcast not found.")
    db.query(Notification).filter(Notification.dedupe_key == f"broadcast:{b.id}").delete()
    db.delete(b)
    record_audit(db, action="BROADCAST_DELETED", resource_type="BROADCAST", actor=actor, resource_id=bid, request=request, before={"title": b.title})
    db.commit()
    publish("broadcast.deleted", payload={"id": bid})
    return Message(message="Broadcast withdrawn.")