from __future__ import annotations

import enum
from datetime import date, datetime
from typing import TYPE_CHECKING, List

from sqlalchemy import Boolean, Date, Enum, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, PKMixin, TimestampMixin, TZDateTime

if TYPE_CHECKING:  # pragma: no cover
    from app.db.models.notification import Notification, NotificationPreference
    from app.db.models.subscription import Budget, Subscription
    from app.db.models.wallet import PaymentMethod


class UserRole(str, enum.Enum):
    USER = "USER"
    ADMIN = "ADMIN"
    SUPER_ADMIN = "SUPER_ADMIN"


class AccountStatus(str, enum.Enum):
    PENDING_VERIFICATION = "PENDING_VERIFICATION"
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"
    BANNED = "BANNED"
    DEACTIVATED = "DEACTIVATED"
    DELETED = "DELETED"


class User(PKMixin, TimestampMixin, Base):
    __tablename__ = "users"

    public_id: Mapped[str] = mapped_column(String(16), unique=True, index=True, nullable=False)  # PP-XXXXXXXX
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(128), nullable=False)
    contact_no: Mapped[str | None] = mapped_column(String(32))
    address: Mapped[str | None] = mapped_column(String(255))
    dob: Mapped[date | None] = mapped_column(Date)
    country: Mapped[str | None] = mapped_column(String(64))
    avatar_url: Mapped[str | None] = mapped_column(String(255))

    role: Mapped[UserRole] = mapped_column(Enum(UserRole, name="user_role"), default=UserRole.USER, nullable=False, index=True)
    account_status: Mapped[AccountStatus] = mapped_column(
        Enum(AccountStatus, name="account_status"), default=AccountStatus.PENDING_VERIFICATION, nullable=False, index=True
    )
    status_reason: Mapped[str | None] = mapped_column(String(255))
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_verified_at: Mapped[datetime | None] = mapped_column(TZDateTime())

    # brute-force protection
    failed_login_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(TZDateTime())
    password_changed_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # MFA (admins)
    totp_secret_enc: Mapped[str | None] = mapped_column(String(255))
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    backup_codes_hash: Mapped[str | None] = mapped_column(Text)  # JSON list of hashes

    last_login_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    last_seen_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    deleted_at: Mapped[datetime | None] = mapped_column(TZDateTime())

    # relationships
    preference: Mapped[UserPreference] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")
    notification_preference: Mapped[NotificationPreference] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    sessions: Mapped[List[RefreshSession]] = relationship(back_populates="user", cascade="all, delete-orphan")
    email_tokens: Mapped[List[EmailToken]] = relationship(back_populates="user", cascade="all, delete-orphan")
    payment_methods: Mapped[List[PaymentMethod]] = relationship(back_populates="user", cascade="all, delete-orphan")
    subscriptions: Mapped[List[Subscription]] = relationship(
        back_populates="user", cascade="all, delete-orphan", foreign_keys="Subscription.user_id"
    )
    budgets: Mapped[List[Budget]] = relationship(back_populates="user", cascade="all, delete-orphan")
    notifications: Mapped[List[Notification]] = relationship(back_populates="user", cascade="all, delete-orphan")

    @property
    def is_admin(self) -> bool:
        return self.role in (UserRole.ADMIN, UserRole.SUPER_ADMIN)

    @property
    def is_super_admin(self) -> bool:
        return self.role == UserRole.SUPER_ADMIN

    @property
    def is_locked(self) -> bool:
        from app.db.base import utcnow

        return bool(self.locked_until and self.locked_until > utcnow())


class UserPreference(PKMixin, TimestampMixin, Base):
    __tablename__ = "user_preferences"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="BDT", nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Dhaka", nullable=False)
    locale: Mapped[str] = mapped_column(String(10), default="en-BD", nullable=False)
    theme: Mapped[str] = mapped_column(String(10), default="system", nullable=False)  # light | dark | system
    date_format: Mapped[str] = mapped_column(String(20), default="DD MMM YYYY", nullable=False)
    week_start: Mapped[int] = mapped_column(Integer, default=6, nullable=False)  # 6 = Saturday (BD), 0 = Monday
    monthly_budget_cap: Mapped[float | None] = mapped_column()
    default_reminder_days: Mapped[str] = mapped_column(String(20), default="7,3,1", nullable=False)

    user: Mapped[User] = relationship(back_populates="preference")


class RefreshSession(PKMixin, TimestampMixin, Base):
    """One row per signed-in device. Holds the hashed refresh token (rotating)."""

    __tablename__ = "refresh_sessions"
    __table_args__ = (Index("ix_refresh_sessions_user_active", "user_id", "revoked_at"),)

    session_id: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    user_agent: Mapped[str | None] = mapped_column(String(255))
    ip_address: Mapped[str | None] = mapped_column(String(45))
    device_label: Mapped[str | None] = mapped_column(String(120))
    location_hint: Mapped[str | None] = mapped_column(String(120))
    expires_at: Mapped[datetime] = mapped_column(TZDateTime(), nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    revoked_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    revoked_reason: Mapped[str | None] = mapped_column(String(64))
    is_admin_session: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    user: Mapped[User] = relationship(back_populates="sessions")

    @property
    def is_active(self) -> bool:
        from app.db.base import utcnow

        return self.revoked_at is None and self.expires_at > utcnow()


class EmailTokenPurpose(str, enum.Enum):
    EMAIL_VERIFY = "EMAIL_VERIFY"
    PASSWORD_RESET = "PASSWORD_RESET"
    EMAIL_CHANGE = "EMAIL_CHANGE"
    ACCOUNT_DELETE = "ACCOUNT_DELETE"


class EmailToken(PKMixin, TimestampMixin, Base):
    __tablename__ = "email_tokens"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    purpose: Mapped[EmailTokenPurpose] = mapped_column(Enum(EmailTokenPurpose, name="email_token_purpose"), nullable=False)
    payload: Mapped[str | None] = mapped_column(String(254))  # e.g. new email for EMAIL_CHANGE
    expires_at: Mapped[datetime] = mapped_column(TZDateTime(), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(TZDateTime())
    requested_ip: Mapped[str | None] = mapped_column(String(45))

    user: Mapped[User] = relationship(back_populates="email_tokens")
