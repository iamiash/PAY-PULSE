from __future__ import annotations

import re
from datetime import date

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.security import validate_password_strength
from app.db.schemas.common import ORMModel

_PHONE_RX = re.compile(r"^\+?[0-9 ()-]{7,20}$")


class UserUpdate(BaseModel):
    full_name: str | None = Field(None, min_length=2, max_length=120)
    contact_no: str | None = Field(None, max_length=32)
    address: str | None = Field(None, max_length=255)
    country: str | None = Field(None, max_length=64)
    dob: date | None = None

    @field_validator("contact_no")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        if v and not _PHONE_RX.match(v.strip()):
            raise ValueError("Enter a valid phone number.")
        return v.strip() if v else v


class PreferencesOut(ORMModel):
    currency: str
    timezone: str
    locale: str
    theme: str
    date_format: str
    week_start: int
    monthly_budget_cap: float | None = None
    default_reminder_days: str


class PreferencesUpdate(BaseModel):
    currency: str | None = Field(None, min_length=3, max_length=3)
    timezone: str | None = Field(None, max_length=64)
    locale: str | None = Field(None, max_length=10)
    theme: str | None = Field(None, pattern="^(light|dark|system)$")
    date_format: str | None = Field(None, max_length=20)
    week_start: int | None = Field(None, ge=0, le=6)
    monthly_budget_cap: float | None = Field(None, ge=0)
    default_reminder_days: str | None = Field(None, pattern=r"^\d{1,2}(,\d{1,2}){0,4}$")

    @field_validator("currency")
    @classmethod
    def _cur(cls, v: str | None) -> str | None:
        return v.upper() if v else v


class NotificationPrefsOut(ORMModel):
    email_renewals: bool
    email_security: bool
    email_budget: bool
    email_monthly_digest: bool
    email_broadcasts: bool
    inapp_renewals: bool
    inapp_price_changes: bool
    inapp_trials: bool
    quiet_hours_start: int | None = None
    quiet_hours_end: int | None = None


class NotificationPrefsUpdate(BaseModel):
    email_renewals: bool | None = None
    email_security: bool | None = None
    email_budget: bool | None = None
    email_monthly_digest: bool | None = None
    email_broadcasts: bool | None = None
    inapp_renewals: bool | None = None
    inapp_price_changes: bool | None = None
    inapp_trials: bool | None = None
    quiet_hours_start: int | None = Field(None, ge=0, le=23)
    quiet_hours_end: int | None = Field(None, ge=0, le=23)


class ChangePasswordReq(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str | None = None
    logout_other_sessions: bool = True

    @field_validator("new_password")
    @classmethod
    def _pw(cls, v: str) -> str:
        ok, msg = validate_password_strength(v)
        if not ok:
            raise ValueError(msg)
        return v

    @model_validator(mode="after")
    def _confirm(self) -> ChangePasswordReq:
        if self.confirm_password is not None and self.confirm_password != self.new_password:
            raise ValueError("Passwords do not match.")
        if self.current_password == self.new_password:
            raise ValueError("New password must be different from the current one.")
        return self


class ChangeEmailReq(BaseModel):
    current_password: str
    new_email: EmailStr
    confirm_new_email: EmailStr | None = None

    @model_validator(mode="after")
    def _confirm(self) -> ChangeEmailReq:
        if self.confirm_new_email and self.confirm_new_email.lower() != self.new_email.lower():
            raise ValueError("Email addresses do not match.")
        return self


class VerifyCredentialsReq(BaseModel):
    password: str
    email: EmailStr | None = None


class DeleteAccountReq(BaseModel):
    current_password: str
    confirmation: str = Field(..., description='Type "DELETE" to confirm')
    reason: str | None = Field(None, max_length=255)

    @field_validator("confirmation")
    @classmethod
    def _conf(cls, v: str) -> str:
        if v.strip().upper() != "DELETE":
            raise ValueError('Type DELETE to confirm.')
        return v


class UserDashboardSummary(BaseModel):
    active_subscriptions: int
    trial_subscriptions: int
    monthly_spend: float
    yearly_projection: float
    upcoming_7d_count: int
    upcoming_7d_amount: float
    unread_notifications: int
    payment_methods: int
    budget_used_pct: float | None = None
    currency: str
