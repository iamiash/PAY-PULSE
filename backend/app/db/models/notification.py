from __future__ import annotations

import enum
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, Enum, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, PKMixin, TimestampMixin, TZDateTime

if TYPE_CHECKING:  # pragma: no cover
    from app.db.models.subscription import Subscription
    from app.db.models.user import User


class NotificationCategory(str, enum.Enum):
    RENEWAL = "Renewal"
    PAYMENT = "Payment"
    ACCOUNT = "Account"
    SECURITY = "Security"
    SYSTEM = "System"
    BUDGET = "Budget"
    TRIAL = "Trial"
    PRICE = "Price"
    BROADCAST = "Broadcast"


class NotificationPriority(str, enum.Enum):
    LOW = "low"
    NORMAL = "normal"
    HIGH = "high"
    CRITICAL = "critical"


class Notification(PKMixin, Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_user_read", "user_id", "is_read"),
        Index("ix_notifications_user_created", "user_id", "created_at"),
        Index("ix_notifications_dedupe", "user_id", "subscription_id", "dedupe_key"),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    subscription_id: Mapped[int | None] = mapped_column(ForeignKey("subscriptions.id", ondelete="CASCADE"))
    category: Mapped[NotificationCategory] = mapped_column(
        Enum(NotificationCategory, name="notification_category"), default=NotificationCategory.SYSTEM, nullable=False
    )
    priority: Mapped[NotificationPriority] = mapped_column(
        Enum(NotificationPriority, name="notification_priority"), default=NotificationPriority.NORMAL, nullable=False
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    action_url: Mapped[str | None] = mapped_column(String(255))  # deep link in the SPA
    dedupe_key: Mapped[str | None] = mapped_column(String(80))  # e.g. "renewal:7d:2026-09-13"
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    emailed_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), nullable=False)

    user: Mapped[User] = relationship(back_populates="notifications")
    subscription: Mapped[Subscription | None] = relationship(back_populates="notifications")


class NotificationPreference(PKMixin, TimestampMixin, Base):
    __tablename__ = "notification_preferences"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    email_renewals: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    email_security: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    email_budget: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    email_monthly_digest: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    email_broadcasts: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    inapp_renewals: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    inapp_price_changes: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    inapp_trials: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    quiet_hours_start: Mapped[int | None] = mapped_column()  # 0-23 local
    quiet_hours_end: Mapped[int | None] = mapped_column()

    user: Mapped[User] = relationship(back_populates="notification_preference")
