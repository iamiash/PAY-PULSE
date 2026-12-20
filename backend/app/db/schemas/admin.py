from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Dict, List, Literal

from pydantic import AfterValidator, BaseModel, EmailStr, Field, field_validator

from app.core.security import validate_password_strength
from app.db.schemas.auth import UserOut
from app.db.schemas.common import ORMModel, bcrypt_byte_limit


# ------------------------------------------------------------- dashboard
class MetricCard(BaseModel):
    key: str
    label: str
    value: float
    delta_pct: float | None = None  # vs previous period
    trend: List[float] | None = None  # sparkline
    format: Literal["int", "money", "pct"] = "int"


class AdminDashboardMetrics(BaseModel):
    generated_at: datetime
    currency: str
    cards: List[MetricCard]
    totals: Dict[str, Any]


class SeriesPoint(BaseModel):
    label: str
    value: float
    extra: Dict[str, Any] | None = None


class AdminDashboardCharts(BaseModel):
    user_growth: List[SeriesPoint]
    user_growth_daily: List[SeriesPoint] = []
    user_growth_weekly: List[SeriesPoint] = []
    user_growth_monthly: List[SeriesPoint] = []
    active_users_trend: Dict[str, Any] = {}
    subscription_growth: List[SeriesPoint]
    revenue_tracked: List[SeriesPoint]
    category_distribution: List[SeriesPoint]
    payment_kind_distribution: List[SeriesPoint]
    status_distribution: List[SeriesPoint]
    security_by_day: List[SeriesPoint]
    top_services: List[SeriesPoint]


# ----------------------------------------------------------------- users
class AdminUserRow(ORMModel):
    id: int
    user_id: str = Field(alias="public_id")
    full_name: str
    # str, not EmailStr: erased accounts hold addresses that no longer parse.
    email: str
    role: str
    account_status: str
    email_verified: bool
    mfa_enabled: bool
    country: str | None = None
    avatar_url: str | None = None
    created_at: datetime
    last_login_at: datetime | None = None
    last_seen_at: datetime | None = None
    subscriptions_count: int = 0
    monthly_spend: float = 0
    payment_methods_count: int = 0
    active_sessions: int = 0
    failed_login_attempts: int = 0
    is_locked: bool = False


class AdminUserDetail(BaseModel):
    user: UserOut
    stats: Dict[str, Any]
    subscriptions: List[Dict[str, Any]]
    payment_methods: List[Dict[str, Any]]
    sessions: List[Dict[str, Any]]
    recent_notifications: List[Dict[str, Any]]
    recent_audit: List[Dict[str, Any]]
    security_events: List[Dict[str, Any]]
    budgets: List[Dict[str, Any]]


class AdminUserUpdate(BaseModel):
    full_name: str | None = Field(None, min_length=2, max_length=120)
    email: EmailStr | None = None
    contact_no: str | None = Field(None, max_length=32)
    address: str | None = Field(None, max_length=255)
    country: str | None = Field(None, max_length=64)
    dob: date | None = None
    email_verified: bool | None = None


class AdminUserCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: Annotated[str, AfterValidator(bcrypt_byte_limit)] = Field(..., min_length=8)
    role: Literal["USER", "ADMIN", "SUPER_ADMIN"] = "USER"
    send_welcome_email: bool = True
    must_change_password: bool = True

    @field_validator("password")
    @classmethod
    def _pw(cls, v: str) -> str:
        ok, msg = validate_password_strength(v)
        if not ok:
            raise ValueError(msg)
        return v


UserAction = Literal[
    "SUSPEND", "UNSUSPEND", "BAN", "UNBAN", "DEACTIVATE", "REACTIVATE",
    "FORCE_LOGOUT", "FORCE_PASSWORD_RESET", "VERIFY_EMAIL", "UNLOCK", "RESET_MFA", "SOFT_DELETE", "RESTORE",
]


class AdminUserActionReq(BaseModel):
    action: UserAction
    reason: str | None = Field(None, max_length=255)
    notify_user: bool = True


class AdminRoleChangeReq(BaseModel):
    role: Literal["USER", "ADMIN", "SUPER_ADMIN"]
    reason: str | None = Field(None, max_length=255)


class AdminBulkUserActionReq(BaseModel):
    user_ids: List[int] = Field(..., min_length=1, max_length=500)
    action: UserAction
    reason: str | None = Field(None, max_length=255)


class AdminSetPasswordReq(BaseModel):
    new_password: Annotated[str, AfterValidator(bcrypt_byte_limit)] = Field(..., min_length=8)
    must_change_password: bool = True
    logout_all_sessions: bool = True

    @field_validator("new_password")
    @classmethod
    def _pw(cls, v: str) -> str:
        ok, msg = validate_password_strength(v)
        if not ok:
            raise ValueError(msg)
        return v


# ---------------------------------------------------------- subscriptions
class AdminSubscriptionRow(BaseModel):
    id: int
    name: str
    provider: str | None
    category: str
    category_color: str
    status: str
    cost: float
    currency: str
    monthly_cost: float
    billing_cycle: str
    next_billing_date: date
    is_trial: bool
    auto_renewal: bool
    payment_kind: str | None
    payment_masked: str | None
    created_at: datetime
    owner_id: int
    owner_user_id: str
    owner_name: str
    owner_email_masked: str


class AdminSubscriptionUpdate(BaseModel):
    status: str | None = None
    category_id: int | None = None
    notes: str | None = Field(None, max_length=2000)
    reason: str | None = Field(None, max_length=255)


# ------------------------------------------------------------------ wallet
class AdminWalletRow(BaseModel):
    id: int
    kind: str
    label: str
    masked_identifier: str
    detail: str  # bank name / network / provider
    is_default: bool
    is_active: bool
    subscriptions_count: int
    created_at: datetime
    owner_id: int
    owner_user_id: str
    owner_name: str
    owner_email_masked: str


# ---------------------------------------------------------------- security
class SecurityEventOut(ORMModel):
    id: int
    user_id: int | None = None
    identifier_attempted: str | None = None
    event_type: str
    severity: str
    description: str
    ip_address: str | None = None
    user_agent: str | None = None
    attempt_count: int
    resolved: bool
    resolved_at: datetime | None = None
    resolution_note: str | None = None
    created_at: datetime
    user_email_masked: str | None = None
    user_public_id: str | None = None


class SecurityMetrics(BaseModel):
    open_events: int
    critical_open: int
    failed_logins_24h: int
    locked_accounts: int
    suspended_accounts: int
    banned_accounts: int
    active_sessions: int
    mfa_enabled_admins: int
    admins_total: int
    top_ips: List[Dict[str, Any]]
    by_type: List[Dict[str, Any]]


class ResolveSecurityReq(BaseModel):
    note: str | None = Field(None, max_length=255)


# ------------------------------------------------------------------- audit
class AuditLogOut(ORMModel):
    id: int
    request_id: str | None = None
    actor_user_id: int | None = None
    actor_role: str | None = None
    target_user_id: int | None = None
    action: str
    resource_type: str
    resource_id: str | None = None
    status: str
    ip_address: str | None = None
    user_agent: str | None = None
    http_method: str | None = None
    path: str | None = None
    before_json: str | None = None
    after_json: str | None = None
    metadata_json: str | None = None
    created_at: datetime
    actor_public_id: str | None = None
    actor_name: str | None = None
    target_public_id: str | None = None
    target_name: str | None = None


# --------------------------------------------------------------- settings
class SystemSettingOut(ORMModel):
    key: str
    value: Any
    value_type: str
    group: str
    label: str
    description: str | None = None
    is_public: bool
    is_editable: bool
    updated_at: datetime


class SystemSettingsUpdate(BaseModel):
    values: Dict[str, Any] = Field(..., min_length=1)


# ----------------------------------------------------------- notifications
class NotifyUserRequest(BaseModel):
    """Admin -> single-user direct notification.

    Previously this endpoint accepted a bare ``Dict[str, Any]`` and passed
    ``body.get("priority", "NORMAL")`` straight into ``NotificationPriority(...)``.
    That enum is lowercase (``low``/``normal``/``high``/``critical``), so the
    default value raised ``ValueError: 'NORMAL' is not a valid
    NotificationPriority`` and the endpoint returned HTTP 500 for every caller.

    The validator below normalises any casing, so legacy clients sending
    ``"NORMAL"`` or ``"High"`` keep working instead of crashing.
    """

    title: str = Field(..., min_length=3, max_length=160)
    message: str = Field(..., min_length=1, max_length=4000)
    priority: Literal["low", "normal", "high", "critical"] = "normal"
    action_url: str | None = Field(None, max_length=255)
    send_email: bool = False

    @field_validator("priority", mode="before")
    @classmethod
    def _normalise_priority(cls, v: Any) -> Any:
        if v is None or (isinstance(v, str) and not v.strip()):
            return "normal"
        if isinstance(v, str):
            return v.strip().lower()
        return v


# ------------------------------------------------------------- broadcasts
class BroadcastCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=160)
    message: str = Field(..., min_length=3, max_length=4000)
    audience: Literal["all", "users", "admins", "active", "unverified"] = "all"
    severity: Literal["info", "success", "warning", "danger"] = "info"
    action_url: str | None = Field(None, max_length=255)
    send_email: bool = False
    scheduled_for: datetime | None = None
    expires_at: datetime | None = None
    is_pinned: bool = False


class BroadcastOut(ORMModel):
    id: int
    title: str
    message: str
    audience: str
    severity: str
    action_url: str | None = None
    send_email: bool
    scheduled_for: datetime | None = None
    sent_at: datetime | None = None
    expires_at: datetime | None = None
    is_pinned: bool
    recipient_count: int
    read_count: int = 0
    created_at: datetime
    created_by_name: str | None = None


# ------------------------------------------------------------------ health
class SystemHealth(BaseModel):
    status: str
    version: str
    environment: str
    uptime_seconds: float
    database: Dict[str, Any]
    scheduler: Dict[str, Any]
    websocket: Dict[str, Any]
    email: Dict[str, Any]
    storage: Dict[str, Any]
    errors_last_hour: int
    checked_at: datetime


class AdminAnalytics(BaseModel):
    period: str
    currency: str
    kpis: Dict[str, Any]
    mrr_by_month: List[Dict[str, Any]]
    new_users_by_month: List[Dict[str, Any]]
    churn: Dict[str, Any]
    category_share: List[Dict[str, Any]]
    top_services: List[Dict[str, Any]]
    cycle_mix: List[Dict[str, Any]]
    payment_mix: List[Dict[str, Any]]
    cohort_retention: List[Dict[str, Any]]
    country_distribution: List[Dict[str, Any]]
    trial_funnel: Dict[str, Any]