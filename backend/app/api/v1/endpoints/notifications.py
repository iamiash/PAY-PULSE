from __future__ import annotations

from typing import List

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, page_params
from app.core.events import publish
from app.core.exceptions import NotFoundError
from app.core.security import utcnow
from app.db.database import get_db
from app.db.models import Broadcast, BroadcastReceipt, Notification, User
from app.db.models.notification import NotificationCategory
from app.db.schemas import Message, NotificationOut, Page, PageParams, UnreadSummary

router = APIRouter()


@router.get("", response_model=Page[NotificationOut])
@router.get("/", response_model=Page[NotificationOut], include_in_schema=False)
def list_notifications(p: PageParams = Depends(page_params), category: str | None = None, unread_only: bool = False,
                       db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.query(Notification).filter(Notification.user_id == user.id)
    if category and category.lower() != "all":
        q = q.filter(Notification.category == NotificationCategory(category))
    if unread_only:
        q = q.filter(Notification.is_read.is_(False))
    if p.q:
        like = f"%{p.q}%"
        q = q.filter(Notification.title.ilike(like) | Notification.message.ilike(like))
    total = q.count()
    rows = q.order_by(Notification.created_at.desc()).offset(p.offset).limit(p.page_size).all()
    return Page[NotificationOut].build([NotificationOut.model_validate(n) for n in rows], total, p.page, p.page_size)


@router.get("/unread", response_model=UnreadSummary)
def unread(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.query(Notification.category, func.count(Notification.id)).filter(Notification.user_id == user.id, Notification.is_read.is_(False)).group_by(Notification.category).all()
    by_cat = {c.value if hasattr(c, "value") else str(c): n for c, n in rows}
    latest = db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read.is_(False)).order_by(Notification.created_at.desc()).first()
    return UnreadSummary(total_unread=sum(by_cat.values()), by_category=by_cat, latest=NotificationOut.model_validate(latest) if latest else None)


@router.patch("/read-all", response_model=Message)
@router.post("/mark-all-read", response_model=Message, include_in_schema=False)
def read_all(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read.is_(False)).update({"is_read": True, "read_at": utcnow()})
    db.commit()
    publish("notification.read", user_id=user.id, payload={"all": True, "count": n})
    return Message(message=f"{n} notification(s) marked as read.")


@router.patch("/{notif_id}/read", response_model=NotificationOut)
def mark_read(notif_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise NotFoundError("Notification not found.")
    if not n.is_read:
        n.is_read, n.read_at = True, utcnow()
        db.commit()
        publish("notification.read", user_id=user.id, payload={"id": n.id})
    return NotificationOut.model_validate(n)


@router.patch("/{notif_id}/unread", response_model=NotificationOut)
def mark_unread(notif_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise NotFoundError("Notification not found.")
    n.is_read, n.read_at = False, None
    db.commit()
    publish("notification.read", user_id=user.id, payload={"id": n.id, "unread": True})
    return NotificationOut.model_validate(n)


@router.delete("/{notif_id}", response_model=Message)
def delete_notification(notif_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise NotFoundError("Notification not found.")
    db.delete(n)
    db.commit()
    publish("notification.deleted", user_id=user.id, payload={"id": notif_id})
    return Message(message="Notification removed.")


@router.delete("", response_model=Message)
def clear_read(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read.is_(True)).delete()
    db.commit()
    publish("notification.deleted", user_id=user.id, payload={"cleared": n})
    return Message(message=f"{n} read notification(s) cleared.")


# ----------------------------------------------------------- broadcasts (user side)
@router.get("/broadcasts", response_model=List[dict])
def my_broadcasts(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    now = utcnow()
    rows = (db.query(Broadcast, BroadcastReceipt).join(BroadcastReceipt, BroadcastReceipt.broadcast_id == Broadcast.id)
            .filter(BroadcastReceipt.user_id == user.id, BroadcastReceipt.dismissed_at.is_(None), (Broadcast.expires_at.is_(None)) | (Broadcast.expires_at > now))
            .order_by(Broadcast.is_pinned.desc(), Broadcast.sent_at.desc()).limit(20).all())
    return [{"id": b.id, "title": b.title, "message": b.message, "severity": b.severity, "action_url": b.action_url, "is_pinned": b.is_pinned,
             "sent_at": b.sent_at, "read_at": r.read_at} for b, r in rows]


@router.post("/broadcasts/{bid}/read", response_model=Message)
def read_broadcast(bid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    r = db.query(BroadcastReceipt).filter(BroadcastReceipt.broadcast_id == bid, BroadcastReceipt.user_id == user.id).first()
    if r and not r.read_at:
        r.read_at = utcnow()
        db.commit()
    return Message(message="ok")


@router.post("/broadcasts/{bid}/dismiss", response_model=Message)
def dismiss_broadcast(bid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    r = db.query(BroadcastReceipt).filter(BroadcastReceipt.broadcast_id == bid, BroadcastReceipt.user_id == user.id).first()
    if r:
        r.dismissed_at = utcnow()
        r.read_at = r.read_at or utcnow()
        db.commit()
    return Message(message="ok")
