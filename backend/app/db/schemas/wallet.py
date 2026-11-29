from __future__ import annotations

import re
from datetime import date, datetime
from typing import List, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.db.schemas.common import ORMModel

_MOBILE_PROVIDERS = {"bkash", "nagad", "rocket", "upay", "tap", "surecash", "mcash"}
_NETWORKS = {"Visa", "Mastercard", "Amex", "Nexus", "UnionPay", "Discover", "JCB"}


def _digits(v: str) -> str:
    return re.sub(r"\D", "", v or "")


def luhn_ok(number: str) -> bool:
    total, alt = 0, False
    for ch in reversed(number):
        d = int(ch)
        if alt:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        alt = not alt
    return total % 10 == 0


# ------------------------------------------------------------------ shared
class PaymentMethodBase(ORMModel):
    id: int
    kind: str
    label: str
    masked_identifier: str
    last4: str
    is_default: bool
    is_active: bool
    color_hex: str | None = None
    created_at: datetime
    updated_at: datetime
    subscriptions_count: int = 0


# ------------------------------------------------------------------- bank
class BankCreate(BaseModel):
    label: str | None = Field(None, max_length=80)
    bank_name: str = Field(..., min_length=2, max_length=80)
    branch_name: str | None = Field(None, max_length=80)
    account_holder: str | None = Field(None, max_length=120)
    account_number: str = Field(..., min_length=6, max_length=34)
    routing_number: str | None = Field(None, max_length=20)
    swift_code: str | None = Field(None, min_length=8, max_length=11)
    is_default: bool = False
    color_hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")

    @field_validator("account_number", "routing_number")
    @classmethod
    def _num(cls, v: str | None) -> str | None:
        if v is None:
            return v
        d = _digits(v)
        if len(d) < 6:
            raise ValueError("Enter a valid number.")
        return d


class BankUpdate(BaseModel):
    label: str | None = Field(None, max_length=80)
    bank_name: str | None = Field(None, min_length=2, max_length=80)
    branch_name: str | None = Field(None, max_length=80)
    account_holder: str | None = Field(None, max_length=120)
    routing_number: str | None = Field(None, max_length=20)
    swift_code: str | None = Field(None, max_length=11)
    is_default: bool | None = None
    color_hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")


class BankOut(PaymentMethodBase):
    bank_name: str
    branch_name: str | None = None
    account_holder: str | None = None
    masked_routing: str | None = None
    swift_code: str | None = None


# ------------------------------------------------------------------- card
class CardCreate(BaseModel):
    label: str = Field(..., min_length=2, max_length=80)
    network: str = Field(..., max_length=20)
    card_category: Literal["Credit", "Debit", "Prepaid"] = "Credit"
    issuer_bank: str | None = Field(None, max_length=80)
    card_holder: str | None = Field(None, max_length=120)
    card_number: str = Field(..., min_length=12, max_length=23)
    cvc: str | None = Field(None, min_length=3, max_length=4)
    expiry: str = Field(..., description="MM/YY or MM/YYYY")
    is_default: bool = False
    color_hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")

    @field_validator("network")
    @classmethod
    def _net(cls, v: str) -> str:
        v = v.strip().title() if v.lower() != "unionpay" else "UnionPay"
        if v not in _NETWORKS:
            raise ValueError(f"Network must be one of: {', '.join(sorted(_NETWORKS))}.")
        return v

    @field_validator("card_number")
    @classmethod
    def _cn(cls, v: str) -> str:
        d = _digits(v)
        if not 12 <= len(d) <= 19:
            raise ValueError("Card number must be 12–19 digits.")
        if not luhn_ok(d):
            raise ValueError("Card number failed checksum validation.")
        return d

    @field_validator("cvc")
    @classmethod
    def _cvc(cls, v: str | None) -> str | None:
        if v and not v.isdigit():
            raise ValueError("CVC must be digits.")
        return v

    @model_validator(mode="after")
    def _exp(self) -> CardCreate:
        m = re.match(r"^\s*(\d{1,2})\s*/\s*(\d{2}|\d{4})\s*$", self.expiry)
        if not m:
            raise ValueError("Expiry must be MM/YY.")
        month, year = int(m.group(1)), int(m.group(2))
        if year < 100:
            year += 2000
        if not 1 <= month <= 12:
            raise ValueError("Expiry month must be 01–12.")
        today = date.today()
        if (year, month) < (today.year, today.month):
            raise ValueError("Card has already expired.")
        self.expiry = f"{month:02d}/{year % 100:02d}"
        return self

    @property
    def expiry_parts(self) -> tuple[int, int]:
        mm, yy = self.expiry.split("/")
        return int(mm), 2000 + int(yy)


class CardUpdate(BaseModel):
    label: str | None = Field(None, min_length=2, max_length=80)
    card_holder: str | None = Field(None, max_length=120)
    issuer_bank: str | None = Field(None, max_length=80)
    expiry: str | None = None
    is_default: bool | None = None
    color_hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")


class CardOut(PaymentMethodBase):
    network: str
    card_category: str
    issuer_bank: str | None = None
    card_holder: str | None = None
    expiry: str
    is_expired: bool = False
    expires_soon: bool = False


# ----------------------------------------------------------------- mobile
class MobileCreate(BaseModel):
    label: str | None = Field(None, max_length=80)
    provider: str
    account_type: Literal["Personal", "Merchant", "Agent"] = "Personal"
    mobile_number: str = Field(..., min_length=10, max_length=20)
    is_default: bool = False
    color_hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")

    @field_validator("provider")
    @classmethod
    def _prov(cls, v: str) -> str:
        v = v.strip().lower()
        if v not in _MOBILE_PROVIDERS:
            raise ValueError(f"Provider must be one of: {', '.join(sorted(_MOBILE_PROVIDERS))}.")
        return v

    @field_validator("mobile_number")
    @classmethod
    def _mob(cls, v: str) -> str:
        d = _digits(v)
        if d.startswith("880"):
            d = "0" + d[3:]
        if not re.match(r"^01[3-9]\d{8}$", d):
            raise ValueError("Enter a valid Bangladeshi mobile number (e.g. 017XXXXXXXX).")
        return d


class MobileUpdate(BaseModel):
    label: str | None = Field(None, max_length=80)
    account_type: Literal["Personal", "Merchant", "Agent"] | None = None
    is_default: bool | None = None
    color_hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")


class MobileOut(PaymentMethodBase):
    provider: str
    account_type: str


class WalletOverview(BaseModel):
    banks: List[BankOut]
    cards: List[CardOut]
    mobile: List[MobileOut]
    total_methods: int
    default_method_id: int | None = None
    monthly_by_method: List[dict]


class RevealReq(BaseModel):
    current_password: str


class RevealOut(BaseModel):
    kind: str
    full_identifier: str
    expires_in_seconds: int = 30
