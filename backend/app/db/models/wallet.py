"""
Wallet — supertype/subtype design (3NF).
payment_methods holds everything common; one detail table per kind.
All sensitive numbers are Fernet-encrypted; only masked values are ever returned.
"""
from __future__ import annotations

import enum
from datetime import datetime
from typing import TYPE_CHECKING, List

from sqlalchemy import Boolean, Enum, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, PKMixin, TimestampMixin, TZDateTime

if TYPE_CHECKING:  # pragma: no cover
    from app.db.models.subscription import Subscription
    from app.db.models.user import User


class PaymentKind(str, enum.Enum):
    BANK = "bank"
    CARD = "card"
    MOBILE = "mobile"


class PaymentMethod(PKMixin, TimestampMixin, Base):
    __tablename__ = "payment_methods"
    __table_args__ = (Index("ix_payment_methods_user_kind", "user_id", "kind"),)

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    kind: Mapped[PaymentKind] = mapped_column(Enum(PaymentKind, name="payment_kind"), nullable=False)
    label: Mapped[str] = mapped_column(String(80), nullable=False)  # "Primary Sapphire Mastercard"
    masked_identifier: Mapped[str] = mapped_column(String(40), nullable=False)  # "•••• •••• •••• 8890"
    last4: Mapped[str] = mapped_column(String(4), nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    color_hex: Mapped[str | None] = mapped_column(String(7))
    deleted_at: Mapped[datetime | None] = mapped_column(TZDateTime())

    user: Mapped[User] = relationship(back_populates="payment_methods")
    bank: Mapped[PaymentBankDetail | None] = relationship(back_populates="method", uselist=False, cascade="all, delete-orphan")
    card: Mapped[PaymentCardDetail | None] = relationship(back_populates="method", uselist=False, cascade="all, delete-orphan")
    mobile: Mapped[PaymentMobileDetail | None] = relationship(back_populates="method", uselist=False, cascade="all, delete-orphan")
    subscriptions: Mapped[List[Subscription]] = relationship(back_populates="payment_method")


class PaymentBankDetail(PKMixin, Base):
    __tablename__ = "payment_bank_details"

    method_id: Mapped[int] = mapped_column(ForeignKey("payment_methods.id", ondelete="CASCADE"), unique=True, nullable=False)
    bank_name: Mapped[str] = mapped_column(String(80), nullable=False)
    branch_name: Mapped[str | None] = mapped_column(String(80))
    account_holder: Mapped[str | None] = mapped_column(String(120))
    account_number_enc: Mapped[str] = mapped_column(String(255), nullable=False)
    routing_number_enc: Mapped[str | None] = mapped_column(String(255))
    swift_code: Mapped[str | None] = mapped_column(String(11))

    method: Mapped[PaymentMethod] = relationship(back_populates="bank")


class PaymentCardDetail(PKMixin, Base):
    __tablename__ = "payment_card_details"

    method_id: Mapped[int] = mapped_column(ForeignKey("payment_methods.id", ondelete="CASCADE"), unique=True, nullable=False)
    network: Mapped[str] = mapped_column(String(20), nullable=False)  # Visa, Mastercard, Amex, Nexus, UnionPay
    card_category: Mapped[str] = mapped_column(String(10), nullable=False)  # Credit | Debit | Prepaid
    issuer_bank: Mapped[str | None] = mapped_column(String(80))
    card_holder: Mapped[str | None] = mapped_column(String(120))
    card_number_enc: Mapped[str] = mapped_column(String(255), nullable=False)
    cvc_enc: Mapped[str | None] = mapped_column(String(255))
    expiry_month: Mapped[int] = mapped_column(nullable=False)
    expiry_year: Mapped[int] = mapped_column(nullable=False)

    method: Mapped[PaymentMethod] = relationship(back_populates="card")


class PaymentMobileDetail(PKMixin, Base):
    __tablename__ = "payment_mobile_details"

    method_id: Mapped[int] = mapped_column(ForeignKey("payment_methods.id", ondelete="CASCADE"), unique=True, nullable=False)
    provider: Mapped[str] = mapped_column(String(20), nullable=False)  # bkash | nagad | rocket | upay | tap
    account_type: Mapped[str] = mapped_column(String(12), default="Personal", nullable=False)  # Personal | Merchant | Agent
    mobile_number_enc: Mapped[str] = mapped_column(String(255), nullable=False)

    method: Mapped[PaymentMethod] = relationship(back_populates="mobile")
