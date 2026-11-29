from __future__ import annotations

from datetime import date, datetime
from typing import Any, Dict, List, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.db.schemas.common import ORMModel

BillingCycleLit = Literal["Weekly", "Monthly", "Quarterly", "Semi-Annual", "Yearly", "One-Time"]
StatusLit = Literal["Active", "Trial", "Paused", "Expired", "Cancelled", "Idle"]

# Legacy client labels -> canonical cycles, so older frontends keep working.
_CYCLE_ALIASES = {
    "half-yearly": "Semi-Annual", "half yearly": "Semi-Annual", "semiannual": "Semi-Annual",
    "semi-yearly": "Semi-Annual", "biannual": "Semi-Annual", "custom": "One-Time", "one-time": "One-Time",
}


def _norm_cycle(v):
    if isinstance(v, str):
        key = v.strip().lower()
        if key in _CYCLE_ALIASES:
            return _CYCLE_ALIASES[key]
        for opt in ("Weekly", "Monthly", "Quarterly", "Semi-Annual", "Yearly", "One-Time"):
            if opt.lower() == key:
                return opt
    return v


# --------------------------------------------------------------- category
class CategoryOut(ORMModel):
    id: int
    name: str
    slug: str
    description: str | None = None
    icon: str
    color_hex: str
    is_active: bool
    is_system: bool
    sort_order: int
    subscriptions_count: int = 0
    monthly_total: float = 0.0


class CategoryCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=60)
    description: str | None = Field(None, max_length=255)
    icon: str = Field("layers", max_length=40)
    color_hex: str = Field("#6366F1", pattern=r"^#[0-9A-Fa-f]{6}$")
    is_active: bool = True
    sort_order: int = Field(100, ge=0, le=9999)


class CategoryUpdate(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=60)
    description: str | None = Field(None, max_length=255)
    icon: str | None = Field(None, max_length=40)
    color_hex: str | None = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    is_active: bool | None = None
    sort_order: int | None = Field(None, ge=0, le=9999)


# ----------------------------------------------------------- subscription
class _SubscriptionFields(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    provider: str | None = Field(None, max_length=120)
    logo_url: str | None = Field(None, max_length=255)
    website: str | None = Field(None, max_length=255)
    category_id: int
    account_type: Literal["Personal", "Business", "Family"] = "Personal"
    associated_email: EmailStr | None = None
    username: str | None = Field(None, max_length=120)
    associated_contact: str | None = Field(None, max_length=32)
    account_reference: str | None = Field(None, max_length=120)
    notes: str | None = Field(None, max_length=2000)
    plan_type: str = Field(..., min_length=1, max_length=80)
    cost: float = Field(..., ge=0, le=99_999_999)
    currency: str = Field("BDT", min_length=3, max_length=3)
    billing_cycle: BillingCycleLit = "Monthly"
    purchased_date: date
    next_billing_date: date
    end_date: date | None = None
    is_trial: bool = False
    trial_end_date: date | None = None
    post_trial_cost: float | None = Field(None, ge=0)
    auto_renewal: bool = True
    reminder_enabled: bool = True
    reminder_days: str = Field("7,3,1", pattern=r"^\d{1,2}(,\d{1,2}){0,4}$")
    payment_method_id: int | None = None
    is_shared: bool = False
    usage_rating: int | None = Field(None, ge=1, le=5)

    @field_validator("currency")
    @classmethod
    def _cur(cls, v: str) -> str:
        return v.upper()

    @field_validator("website", "logo_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        if v and not v.startswith(("http://", "https://")):
            return "https://" + v
        return v

    @field_validator("billing_cycle", mode="before")
    @classmethod
    def _cycle(cls, v):
        return _norm_cycle(v)


class SubscriptionCreate(_SubscriptionFields):
    status: StatusLit | None = None  # derived if omitted

    @model_validator(mode="after")
    def _dates(self) -> SubscriptionCreate:
        if self.next_billing_date < self.purchased_date:
            raise ValueError("Next billing date cannot be before the purchase date.")
        if self.is_trial and not self.trial_end_date:
            raise ValueError("Trial end date is required for trial subscriptions.")
        if self.end_date and self.end_date < self.purchased_date:
            raise ValueError("End date cannot be before the purchase date.")
        return self


class SubscriptionUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    provider: str | None = Field(None, max_length=120)
    logo_url: str | None = Field(None, max_length=255)
    website: str | None = Field(None, max_length=255)
    category_id: int | None = None
    account_type: Literal["Personal", "Business", "Family"] | None = None
    associated_email: EmailStr | None = None
    username: str | None = Field(None, max_length=120)
    associated_contact: str | None = Field(None, max_length=32)
    account_reference: str | None = Field(None, max_length=120)
    notes: str | None = Field(None, max_length=2000)
    plan_type: str | None = Field(None, min_length=1, max_length=80)
    cost: float | None = Field(None, ge=0)
    currency: str | None = Field(None, min_length=3, max_length=3)
    billing_cycle: BillingCycleLit | None = None
    purchased_date: date | None = None
    next_billing_date: date | None = None
    end_date: date | None = None
    is_trial: bool | None = None
    trial_end_date: date | None = None
    post_trial_cost: float | None = Field(None, ge=0)
    auto_renewal: bool | None = None
    reminder_enabled: bool | None = None
    reminder_days: str | None = Field(None, pattern=r"^\d{1,2}(,\d{1,2}){0,4}$")
    status: StatusLit | None = None
    payment_method_id: int | None = None
    is_shared: bool | None = None
    usage_rating: int | None = Field(None, ge=1, le=5)
    last_used_at: date | None = None
    price_change_note: str | None = Field(None, max_length=255)

    @field_validator("currency")
    @classmethod
    def _cur(cls, v: str | None) -> str | None:
        return v.upper() if v else v

    @field_validator("billing_cycle", mode="before")
    @classmethod
    def _cycle(cls, v):
        return _norm_cycle(v)


class PaymentMethodBrief(ORMModel):
    id: int
    kind: str
    label: str
    masked_identifier: str
    last4: str
    color_hex: str | None = None
    # kind-specific display hints
    provider: str | None = None
    network: str | None = None
    bank_name: str | None = None


class PriceHistoryOut(ORMModel):
    id: int
    old_cost: float | None
    new_cost: float
    currency: str
    effective_from: date
    note: str | None = None
    created_at: datetime


class BillingEventOut(ORMModel):
    id: int
    event_type: str
    amount: float
    currency: str
    billed_on: date
    period_start: date | None = None
    period_end: date | None = None
    source: str
    note: str | None = None


class ShareOut(ORMModel):
    id: int
    member_user_id: int | None = None
    member_name: str
    member_email: str | None = None
    share_percent: float
    share_amount: float | None = None
    is_payer: bool
    settled: bool


class ShareCreate(BaseModel):
    member_name: str = Field(..., min_length=1, max_length=120)
    member_email: EmailStr | None = None
    share_percent: float = Field(..., ge=0, le=100)
    is_payer: bool = False


class SubscriptionOut(ORMModel):
    id: int
    name: str
    provider: str | None = None
    logo_url: str | None = None
    website: str | None = None
    category_id: int
    category: CategoryOut
    account_type: str
    associated_email: str | None = None
    username: str | None = None
    associated_contact: str | None = None
    account_reference: str | None = None
    notes: str | None = None
    plan_type: str
    cost: float
    currency: str
    billing_cycle: str
    purchased_date: date
    next_billing_date: date
    last_billed_date: date | None = None
    end_date: date | None = None
    is_trial: bool
    trial_end_date: date | None = None
    post_trial_cost: float | None = None
    auto_renewal: bool
    reminder_enabled: bool
    reminder_days: str
    status: str
    status_changed_at: datetime | None = None
    is_shared: bool
    usage_rating: int | None = None
    last_used_at: date | None = None
    payment_method_id: int | None = None
    payment_method: PaymentMethodBrief | None = None
    created_at: datetime
    updated_at: datetime
    # derived
    monthly_cost: float = 0
    yearly_cost: float = 0
    days_until_renewal: int | None = None
    tenure_months: int = 0
    total_paid: float = 0
    price_changed_recently: bool = False


class SubscriptionDetailOut(SubscriptionOut):
    price_history: List[PriceHistoryOut] = []
    billing_events: List[BillingEventOut] = []
    shares: List[ShareOut] = []


class SubscriptionStats(BaseModel):
    total: int
    active: int
    trial: int
    paused: int
    expired: int
    cancelled: int
    monthly_total: float
    yearly_total: float
    by_category: List[Dict[str, Any]]
    by_cycle: List[Dict[str, Any]]
    by_payment_kind: List[Dict[str, Any]]
    currency: str


class RenewNowReq(BaseModel):
    billed_on: date | None = None
    amount: float | None = Field(None, ge=0)
    note: str | None = Field(None, max_length=255)


class BulkActionReq(BaseModel):
    ids: List[int] = Field(..., min_length=1, max_length=200)
    action: Literal["pause", "resume", "cancel", "delete", "restore", "set_category", "set_payment_method"]
    category_id: int | None = None
    payment_method_id: int | None = None


class CalendarDay(BaseModel):
    date: date
    total: float
    items: List[Dict[str, Any]]


class CalendarOut(BaseModel):
    month: str  # YYYY-MM
    currency: str
    total: float
    days: List[CalendarDay]


# ---------------------------------------------------------------- budget
class BudgetOut(ORMModel):
    id: int
    category_id: int | None = None
    category: CategoryOut | None = None
    period: str
    limit_amount: float
    currency: str
    alert_threshold_pct: int
    is_active: bool
    spent: float = 0
    used_pct: float = 0
    remaining: float = 0
    status: str = "ok"  # ok | warning | exceeded


class BudgetCreate(BaseModel):
    category_id: int | None = None
    period: Literal["monthly", "yearly"] = "monthly"
    limit_amount: float = Field(..., gt=0)
    currency: str = Field("BDT", min_length=3, max_length=3)
    alert_threshold_pct: int = Field(80, ge=1, le=100)


class BudgetUpdate(BaseModel):
    limit_amount: float | None = Field(None, gt=0)
    alert_threshold_pct: int | None = Field(None, ge=1, le=100)
    is_active: bool | None = None