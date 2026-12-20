from __future__ import annotations

import re
from datetime import date, datetime
from typing import Annotated, Any, List

from pydantic import AfterValidator, BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.security import validate_password_strength
from app.db.schemas.common import ORMModel, bcrypt_byte_limit

_PHONE_RX = re.compile(r"^\+?[0-9 ()-]{7,20}$")


class UserRegister(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: Annotated[str, AfterValidator(bcrypt_byte_limit)] = Field(..., min_length=8, max_length=128)
    confirm_password: str | None = None
    dob: date | None = None
    contact_no: str | None = Field(None, max_length=32)
    address: str | None = Field(None, max_length=255)
    country: str | None = Field(None, max_length=64)
    preferred_currency: str | None = Field(None, min_length=3, max_length=3)
    timezone: str | None = Field(None, max_length=64)
    accept_terms: bool = True

    @field_validator("full_name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if not re.match(r"^[A-Za-z\u0980-\u09FF .'-]+$", v):
            raise ValueError("Name may only contain letters, spaces, apostrophes and hyphens.")
        return v

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return v.strip().lower()

    @field_validator("password")
    @classmethod
    def _pw(cls, v: str) -> str:
        ok, msg = validate_password_strength(v)
        if not ok:
            raise ValueError(msg)
        return v

    @field_validator("contact_no")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        if v and not _PHONE_RX.match(v.strip()):
            raise ValueError("Enter a valid phone number (digits, +, spaces, dashes).")
        return v.strip() if v else v

    @field_validator("dob")
    @classmethod
    def _dob(cls, v: date | None) -> date | None:
        if v:
            today = date.today()
            if v >= today:
                raise ValueError("Date of birth must be in the past.")
            age = today.year - v.year - ((today.month, today.day) < (v.month, v.day))
            if age < 13:
                raise ValueError("You must be at least 13 years old.")
            if age > 120:
                raise ValueError("Please enter a valid date of birth.")
        return v

    @field_validator("preferred_currency")
    @classmethod
    def _cur(cls, v: str | None) -> str | None:
        return v.upper() if v else v

    @model_validator(mode="after")
    def _confirm(self) -> UserRegister:
        if self.confirm_password is not None and self.confirm_password != self.password:
            raise ValueError("Passwords do not match.")
        if not self.accept_terms:
            raise ValueError("You must accept the Terms of Service.")
        return self


class RegistrationResponse(BaseModel):
    success: bool = True
    message: str
    user_id: str
    email: EmailStr
    email_sent: bool
    email_delivery: str  # "smtp" | "outbox" | "failed"
    verification_required: bool = True


class LoginRequest(BaseModel):
    """Accepts `identifier` (User ID or email) — legacy `user_id`/`email` fields still work."""

    identifier: str | None = None
    user_id: str | None = None
    email: str | None = None
    password: str = Field(..., min_length=1, max_length=128)
    mfa_code: str | None = Field(None, min_length=6, max_length=9)
    remember_me: bool = True
    device_label: str | None = Field(None, max_length=120)

    @model_validator(mode="after")
    def _resolve(self) -> LoginRequest:
        ident = (self.identifier or self.user_id or self.email or "").strip()
        if not ident:
            raise ValueError("Enter your User ID or email.")
        self.identifier = ident
        return self

    @property
    def is_email(self) -> bool:
        return "@" in (self.identifier or "")


class UserOut(ORMModel):
    id: int
    user_id: str = Field(alias="public_id")
    full_name: str
    # str, not EmailStr: deleted accounts carry an erased address that no
    # longer parses, and serialization must not crash on it.
    email: str
    role: str
    account_status: str
    status_reason: str | None = None
    email_verified: bool
    mfa_enabled: bool = False
    must_change_password: bool = False
    contact_no: str | None = None
    address: str | None = None
    dob: date | None = None
    country: str | None = None
    avatar_url: str | None = None
    last_login_at: datetime | None = None
    last_seen_at: datetime | None = None
    created_at: datetime
    preferred_currency: str | None = None
    timezone: str | None = None
    locale: str | None = None
    theme: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _flatten_pref(cls, data: Any) -> Any:
        pref = getattr(data, "preference", None)
        if pref is not None and not isinstance(data, dict):
            # Inject preference fields onto a lightweight proxy dict
            d = {k: getattr(data, k) for k in cls.model_fields if hasattr(data, k)}
            d["public_id"] = data.public_id
            d["preferred_currency"] = pref.currency
            d["timezone"] = pref.timezone
            d["locale"] = pref.locale
            d["theme"] = pref.theme
            d["role"] = data.role.value if hasattr(data.role, "value") else data.role
            d["account_status"] = data.account_status.value if hasattr(data.account_status, "value") else data.account_status
            return d
        return data


class TokenPair(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int  # seconds
    refresh_token: str | None = None  # also set as httpOnly cookie
    session_id: str
    user: UserOut
    mfa_required: bool = False


class MfaChallenge(BaseModel):
    mfa_required: bool = True
    challenge_token: str
    message: str = "Enter the 6-digit code from your authenticator app."


class RefreshRequest(BaseModel):
    refresh_token: str | None = None  # falls back to cookie


class ForgotPasswordReq(BaseModel):
    email: EmailStr


class ResendVerificationReq(BaseModel):
    email: EmailStr


class ResendUserIdReq(BaseModel):
    email: EmailStr


class ResetPasswordReq(BaseModel):
    token: str = Field(..., min_length=16)
    new_password: Annotated[str, AfterValidator(bcrypt_byte_limit)] = Field(..., min_length=8, max_length=128)
    confirm_password: str | None = None

    @field_validator("new_password")
    @classmethod
    def _pw(cls, v: str) -> str:
        ok, msg = validate_password_strength(v)
        if not ok:
            raise ValueError(msg)
        return v

    @model_validator(mode="after")
    def _confirm(self) -> ResetPasswordReq:
        if self.confirm_password is not None and self.confirm_password != self.new_password:
            raise ValueError("Passwords do not match.")
        return self


class VerifyEmailReq(BaseModel):
    token: str | None = Field(None, min_length=16)
    email: EmailStr | None = None
    code: str | None = Field(None, pattern=r"^\d{6}$")

    @model_validator(mode="after")
    def _require_one_method(self) -> VerifyEmailReq:
        if not self.token and not (self.email and self.code):
            raise ValueError("Provide a token, or e-mail plus a 6-digit code.")
        return self


class PasswordStrengthReq(BaseModel):
    password: str = Field(..., max_length=128)


class PasswordStrengthOut(BaseModel):
    score: int
    valid: bool
    message: str
    suggestions: List[str] = []


class SessionOut(ORMModel):
    session_id: str
    device_label: str | None
    user_agent: str | None
    ip_address: str | None
    location_hint: str | None
    created_at: datetime
    last_used_at: datetime | None
    expires_at: datetime
    is_current: bool = False
    is_admin_session: bool = False


class MfaSetupOut(BaseModel):
    secret: str
    otpauth_uri: str
    qr_svg: str


class MfaVerifyReq(BaseModel):
    code: str = Field(..., min_length=6, max_length=9)


class MfaEnableOut(BaseModel):
    enabled: bool
    backup_codes: List[str]


class MfaDisableReq(BaseModel):
    current_password: str
    code: str | None = None
