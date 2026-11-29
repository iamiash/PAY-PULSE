from __future__ import annotations

import enum
from datetime import datetime
from typing import List

from sqlalchemy import Boolean, Enum, ForeignKey, Index, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, PKMixin, TimestampMixin, TZDateTime


class SettingType(str, enum.Enum):
    BOOL = "bool"
    INT = "int"
    FLOAT = "float"
    STRING = "string"
    JSON = "json"


class SystemSetting(PKMixin, TimestampMixin, Base):
    """Typed key/value store edited from the admin panel; read through settings_service (cached)."""

    __tablename__ = "system_settings"

    key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    value_type: Mapped[SettingType] = mapped_column(Enum(SettingType, name="setting_type"), nullable=False)
    group: Mapped[str] = mapped_column(String(32), default="general", nullable=False)  # general|security|email|billing|ui
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255))
    is_public: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)  # exposed to /public/config
    is_editable: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class BroadcastAudience(str, enum.Enum):
    ALL = "all"
    USERS = "users"
    ADMINS = "admins"
    ACTIVE = "active"
    UNVERIFIED = "unverified"


class Broadcast(PKMixin, TimestampMixin, Base):
    __tablename__ = "broadcasts"

    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    audience: Mapped[BroadcastAudience] = mapped_column(Enum(BroadcastAudience, name="broadcast_audience"), nullable=False)
    severity: Mapped[str] = mapped_column(String(10), default="info", nullable=False)  # info|success|warning|danger
    action_url: Mapped[str | None] = mapped_column(String(255))
    send_email: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    scheduled_for: Mapped[datetime | None] = mapped_column(TZDateTime())
    sent_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    expires_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    recipient_count: Mapped[int] = mapped_column(default=0, nullable=False)

    receipts: Mapped[List[BroadcastReceipt]] = relationship(back_populates="broadcast", cascade="all, delete-orphan")


class BroadcastReceipt(PKMixin, Base):
    __tablename__ = "broadcast_receipts"
    __table_args__ = (UniqueConstraint("broadcast_id", "user_id", name="uq_broadcast_user"),)

    broadcast_id: Mapped[int] = mapped_column(ForeignKey("broadcasts.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    delivered_at: Mapped[datetime] = mapped_column(TZDateTime(), nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    dismissed_at: Mapped[datetime | None] = mapped_column(TZDateTime())

    broadcast: Mapped[Broadcast] = relationship(back_populates="receipts")


class Currency(PKMixin, Base):
    __tablename__ = "currencies"

    code: Mapped[str] = mapped_column(String(3), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(48), nullable=False)
    symbol: Mapped[str] = mapped_column(String(6), nullable=False)
    decimals: Mapped[int] = mapped_column(default=2, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class FxRate(PKMixin, Base):
    """Rate to convert 1 unit of `base` into `quote`. Base is always the platform base currency."""

    __tablename__ = "fx_rates"
    __table_args__ = (Index("ix_fx_rates_pair_date", "base", "quote", "as_of"),)

    base: Mapped[str] = mapped_column(String(3), nullable=False)
    quote: Mapped[str] = mapped_column(String(3), nullable=False)
    rate: Mapped[float] = mapped_column(Numeric(18, 8), nullable=False)
    as_of: Mapped[datetime] = mapped_column(TZDateTime(), nullable=False)
    source: Mapped[str] = mapped_column(String(32), default="manual", nullable=False)
