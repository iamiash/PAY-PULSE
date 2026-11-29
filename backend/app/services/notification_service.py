"""Creates in-app notifications (deduped), optionally e-mails, and publishes WS events."""
from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from app.core.events import publish
from app.db.base import utcnow
from app.db.models import Notification, NotificationPreference, User
from app.db.models.notification import NotificationCategory, NotificationPriority

log = logging.getLogger("paypulse.notify")


def get_prefs(db: Session, user: User) -> NotificationPreference:
    if user.notification_preference is None:
        pref = NotificationPreference(user_id=user.id)
        db.add(pref)
        db.flush()
        user.notification_preference = pref
    return user.notification_preference


def notify(
    db: Session,
    user: User,
    *,
    title: str,
    message: str,
    category: NotificationCategory = NotificationCategory.SYSTEM,
    priority: NotificationPriority = NotificationPriority.NORMAL,
    subscription_id: int | None = None,
    action_url: str | None = None,
    dedupe_key: str | None = None,
    respect_inapp_pref: bool = True,
) -> Notification | None:
    """Adds a notification to the session (caller commits) and schedules a WS push."""
    if respect_inapp_pref:
        p = get_prefs(db, user)
        if category == NotificationCategory.RENEWAL and not p.inapp_renewals:
            return None
        if category == NotificationCategory.PRICE and not p.inapp_price_changes:
            return None
        if category == NotificationCategory.TRIAL and not p.inapp_trials:
            return None
    if dedupe_key:
        exists = (
            db.query(Notification.id)
            .filter(Notification.user_id == user.id, Notification.subscription_id == subscription_id, Notification.dedupe_key == dedupe_key)
            .first()
        )
        if exists:
            return None
    n = Notification(
        user_id=user.id,
        subscription_id=subscription_id,
        category=category,
        priority=priority,
        title=title[:160],
        message=message,
        action_url=action_url,
        dedupe_key=dedupe_key,
        created_at=utcnow(),
    )
    db.add(n)
    db.flush()
    publish(
        "notification.created",
        user_id=user.id,
        payload={"id": n.id, "title": n.title, "category": n.category.value, "priority": n.priority.value, "action_url": action_url},
    )
    return n


def unread_count(db: Session, user_id: int) -> int:
    return db.query(Notification).filter(Notification.user_id == user_id, Notification.is_read.is_(False)).count()
