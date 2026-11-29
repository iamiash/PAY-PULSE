from __future__ import annotations

import enum
from datetime import date, datetime
from typing import TYPE_CHECKING, List

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, PKMixin, TimestampMixin, TZDateTime

if TYPE_CHECKING:  # pragma: no cover
    from app.db.models.notification import Notification
    from app.db.models.user import User
    from app.db.models.wallet import PaymentMethod


class BillingCycle(str, enum.Enum):
    WEEKLY = "Weekly"
    MONTHLY = "Monthly"
    QUARTERLY = "Quarterly"
    SEMI_ANNUAL = "Semi-Annual"
    YEARLY = "Yearly"
    ONE_TIME = "One-Time"

    @property
    def months(self) -> float:
        return {
            "Weekly": 12 / 52,
            "Monthly": 1,
            "Quarterly": 3,
            "Semi-Annual": 6,
            "Yearly": 12,
            "One-Time": 0,
        }[self.value]


class SubscriptionStatus(str, enum.Enum):
    ACTIVE = "Active"
    TRIAL = "Trial"
    PAUSED = "Paused"
    EXPIRED = "Expired"
    CANCELLED = "Cancelled"
    IDLE = "Idle"  # kept for backward compat with old UI filter


class Category(PKMixin, TimestampMixin, Base):
    """Admin-managed. Every subscription references one. Disabling cascades to UI filters."""

    __tablename__ = "categories"

    name: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    slug: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(String(255))
    icon: Mapped[str] = mapped_column(String(40), default="layers", nullable=False)  # lucide icon name
    color_hex: Mapped[str] = mapped_column(String(7), default="#6366F1", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)  # cannot be deleted
    sort_order: Mapped[int] = mapped_column(Integer, default=100, nullable=False)

    subscriptions: Mapped[List[Subscription]] = relationship(back_populates="category")
    budgets: Mapped[List[Budget]] = relationship(back_populates="category")


class Subscription(PKMixin, TimestampMixin, Base):
    __tablename__ = "subscriptions"
    __table_args__ = (
        Index("ix_subscriptions_user_next_billing", "user_id", "next_billing_date"),
        Index("ix_subscriptions_user_status", "user_id", "status"),
        CheckConstraint("cost >= 0", name="ck_subscriptions_cost_nonneg"),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False, index=True)
    payment_method_id: Mapped[int | None] = mapped_column(ForeignKey("payment_methods.id", ondelete="SET NULL"), index=True)

    # identity
    name: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    provider: Mapped[str | None] = mapped_column(String(120))
    logo_url: Mapped[str | None] = mapped_column(String(255))
    website: Mapped[str | None] = mapped_column(String(255))
    account_type: Mapped[str] = mapped_column(String(20), default="Personal", nullable=False)  # Personal | Business | Family
    associated_email: Mapped[str | None] = mapped_column(String(254))
    username: Mapped[str | None] = mapped_column(String(120))
    associated_contact: Mapped[str | None] = mapped_column(String(32))
    account_reference: Mapped[str | None] = mapped_column(String(120))
    notes: Mapped[str | None] = mapped_column(Text)

    # plan & billing
    plan_type: Mapped[str] = mapped_column(String(80), nullable=False)
    cost: Mapped[float] = mapped_column(Numeric(12, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="BDT", nullable=False)
    billing_cycle: Mapped[BillingCycle] = mapped_column(Enum(BillingCycle, name="billing_cycle"), nullable=False)
    purchased_date: Mapped[date] = mapped_column(Date, nullable=False)
    next_billing_date: Mapped[date] = mapped_column(Date, nullable=False)
    last_billed_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)  # for cancelled / fixed-term

    # trial
    is_trial: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    trial_end_date: Mapped[date | None] = mapped_column(Date)
    post_trial_cost: Mapped[float | None] = mapped_column(Numeric(12, 2))

    # behaviour
    auto_renewal: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    reminder_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    reminder_days: Mapped[str] = mapped_column(String(20), default="7,3,1", nullable=False)
    status: Mapped[SubscriptionStatus] = mapped_column(
        Enum(SubscriptionStatus, name="subscription_status"), default=SubscriptionStatus.ACTIVE, nullable=False
    )
    status_changed_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    is_shared: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    usage_rating: Mapped[int | None] = mapped_column(Integer)  # 1-5 self-reported usage (Smart Savings)
    last_used_at: Mapped[date | None] = mapped_column(Date)
    deleted_at: Mapped[datetime | None] = mapped_column(TZDateTime(), index=True)

    user: Mapped[User] = relationship(back_populates="subscriptions", foreign_keys=[user_id])
    category: Mapped[Category] = relationship(back_populates="subscriptions")
    payment_method: Mapped[PaymentMethod | None] = relationship(back_populates="subscriptions")
    price_history: Mapped[List[SubscriptionPriceHistory]] = relationship(
        back_populates="subscription", cascade="all, delete-orphan", order_by="SubscriptionPriceHistory.effective_from.desc()"
    )
    billing_events: Mapped[List[BillingEvent]] = relationship(
        back_populates="subscription", cascade="all, delete-orphan", order_by="BillingEvent.billed_on.desc()"
    )
    shares: Mapped[List[SubscriptionShare]] = relationship(back_populates="subscription", cascade="all, delete-orphan")
    notifications: Mapped[List[Notification]] = relationship(back_populates="subscription")

    # ---- derived helpers (pure, no I/O)
    @property
    def monthly_cost(self) -> float:
        m = self.billing_cycle.months
        return float(self.cost) / m if m else 0.0

    @property
    def yearly_cost(self) -> float:
        return self.monthly_cost * 12

    @property
    def reminder_day_list(self) -> List[int]:
        return sorted({int(x) for x in (self.reminder_days or "").split(",") if x.strip().isdigit()}, reverse=True)


class SubscriptionPriceHistory(PKMixin, Base):
    __tablename__ = "subscription_price_history"

    subscription_id: Mapped[int] = mapped_column(ForeignKey("subscriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    old_cost: Mapped[float | None] = mapped_column(Numeric(12, 2))
    new_cost: Mapped[float] = mapped_column(Numeric(12, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    changed_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), nullable=False)

    subscription: Mapped[Subscription] = relationship(back_populates="price_history")


class BillingEventType(str, enum.Enum):
    CHARGE = "CHARGE"
    RENEWAL = "RENEWAL"
    REFUND = "REFUND"
    TRIAL_START = "TRIAL_START"
    TRIAL_CONVERTED = "TRIAL_CONVERTED"
    SKIPPED = "SKIPPED"


class BillingEvent(PKMixin, Base):
    """Fact table — every charge/renewal recorded here powers analytics & reports."""

    __tablename__ = "billing_events"
    __table_args__ = (Index("ix_billing_events_user_billed_on", "user_id", "billed_on"),)

    subscription_id: Mapped[int] = mapped_column(ForeignKey("subscriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    payment_method_id: Mapped[int | None] = mapped_column(ForeignKey("payment_methods.id", ondelete="SET NULL"))
    event_type: Mapped[BillingEventType] = mapped_column(Enum(BillingEventType, name="billing_event_type"), nullable=False)
    amount: Mapped[float] = mapped_column(Numeric(12, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    billed_on: Mapped[date] = mapped_column(Date, nullable=False)
    period_start: Mapped[date | None] = mapped_column(Date)
    period_end: Mapped[date | None] = mapped_column(Date)
    source: Mapped[str] = mapped_column(String(20), default="system", nullable=False)  # system | manual | import
    note: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), nullable=False)

    subscription: Mapped[Subscription] = relationship(back_populates="billing_events")


class SubscriptionShare(PKMixin, TimestampMixin, Base):
    """Family / shared plan cost split. member_user_id is optional (external member by name/email)."""

    __tablename__ = "subscription_shares"
    __table_args__ = (UniqueConstraint("subscription_id", "member_email", name="uq_share_member"),)

    subscription_id: Mapped[int] = mapped_column(ForeignKey("subscriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    member_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    member_name: Mapped[str] = mapped_column(String(120), nullable=False)
    member_email: Mapped[str | None] = mapped_column(String(254))
    share_percent: Mapped[float] = mapped_column(Numeric(5, 2), default=0, nullable=False)
    share_amount: Mapped[float | None] = mapped_column(Numeric(12, 2))
    is_payer: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    settled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    subscription: Mapped[Subscription] = relationship(back_populates="shares")


class Budget(PKMixin, TimestampMixin, Base):
    __tablename__ = "budgets"
    __table_args__ = (UniqueConstraint("user_id", "category_id", "period", name="uq_budget_user_cat_period"),)

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"))  # NULL = overall
    period: Mapped[str] = mapped_column(String(10), default="monthly", nullable=False)  # monthly | yearly
    limit_amount: Mapped[float] = mapped_column(Numeric(12, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="BDT", nullable=False)
    alert_threshold_pct: Mapped[int] = mapped_column(Integer, default=80, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_alerted_at: Mapped[datetime | None] = mapped_column(TZDateTime())

    user: Mapped[User] = relationship(back_populates="budgets")
    category: Mapped[Category | None] = relationship(back_populates="budgets")
