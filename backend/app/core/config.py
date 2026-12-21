"""
PAY-PULSE — Application settings.

Every secret is loaded from the environment (or backend/.env). In production the
application REFUSES to start if a required secret is missing or weak.
"""
from __future__ import annotations

import ipaddress
import os
import secrets
from functools import lru_cache
from pathlib import Path
from typing import List, Literal

from cryptography.fernet import Fernet
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent.parent  # backend/


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # ------------------------------------------------------------------ app
    PROJECT_NAME: str = "PAY-PULSE"
    VERSION: str = "2.0.0"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: Literal["development", "staging", "production", "test"] = "development"
    DEBUG: bool = False
    LOG_LEVEL: str = "INFO"
    FRONTEND_URL: str = "http://localhost:3000"
    BACKEND_URL: str = "http://localhost:8000"
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173"
    TRUSTED_PROXY_CIDRS: str = ""

    # ------------------------------------------------------------- database
    # SQLite by default. Switch to PostgreSQL by setting DATABASE_URL in .env:
    # DATABASE_URL=postgresql+psycopg://paypulse:paypulse@localhost:5432/paypulse
    DATABASE_URL: str = f"sqlite:///{BASE_DIR / 'paypulse.db'}"
    DB_ECHO: bool = False

    # ------------------------------------------------------------- security
    SECRET_KEY: str = Field(default="", description="JWT signing key (>=32 chars)")
    ENCRYPTION_KEY: str = Field(default="", description="Fernet key for wallet data")
    ENCRYPTION_KEY_PREVIOUS: str = Field(default="", description="Comma-separated old keys for rotation")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    REFRESH_COOKIE_NAME: str = "pp_refresh"
    COOKIE_SECURE: bool = False  # True behind HTTPS
    COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "lax"
    PASSWORD_MIN_LENGTH: int = 8
    MAX_FAILED_LOGIN_ATTEMPTS: int = 5
    ACCOUNT_LOCKOUT_MINUTES: int = 15
    EMAIL_VERIFY_TOKEN_HOURS: int = 24
    # 3 minutes - deliberately short: reset links are single-use and high-value.
    PASSWORD_RESET_TOKEN_HOURS: float = 3 / 60
    RATE_LIMIT_DEFAULT: str = "120/minute"
    RATE_LIMIT_AUTH: str = "10/minute"
    ADMIN_MFA_REQUIRED: bool = False  # flip to True once admins enrolled TOTP

    # -------------------------------------------------------- super admin
    SUPER_ADMIN_EMAIL: str = "admin@paypulse.app"
    SUPER_ADMIN_PASSWORD: str = ""
    SUPER_ADMIN_NAME: str = "PAY-PULSE Super Admin"
    SUPER_ADMIN_USER_ID: str = "ADM-ROOT01"

    # ---------------------------------------------------------------- email
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_USE_TLS: bool = True
    SMTP_FROM_EMAIL: str = "noreply@paypulse.app"
    SMTP_FROM_NAME: str = "PAY-PULSE"
    EMAIL_OUTBOX_DIR: str = str(BASE_DIR / "static" / "outbox")

    # ----------------------------------------------------------- defaults
    DEFAULT_CURRENCY: str = "BDT"
    DEFAULT_TIMEZONE: str = "Asia/Dhaka"
    DEFAULT_LOCALE: str = "en-BD"
    DEFAULT_COUNTRY: str = "Bangladesh"
    REMINDER_DAYS_DEFAULT: str = "7,3,1"

    # ------------------------------------------------------------- storage
    UPLOAD_DIR: str = str(BASE_DIR / "static" / "uploads")
    MAX_UPLOAD_MB: int = 3
    ALLOWED_IMAGE_TYPES: str = "image/jpeg,image/png,image/webp"

    # ----------------------------------------------------------- scheduler
    SCHEDULER_ENABLED: bool = True
    SCHEDULER_TIMEZONE: str = "Asia/Dhaka"

    # ============================================================ helpers
    @property
    def cors_origins(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def reminder_days(self) -> List[int]:
        return sorted({int(x) for x in self.REMINDER_DAYS_DEFAULT.split(",") if x.strip().isdigit()}, reverse=True)

    @property
    def allowed_image_types(self) -> List[str]:
        return [t.strip() for t in self.ALLOWED_IMAGE_TYPES.split(",") if t.strip()]

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @property
    def email_configured(self) -> bool:
        return bool(self.SMTP_HOST and self.SMTP_USERNAME and self.SMTP_PASSWORD)

    @property
    def encryption_keys(self) -> List[bytes]:
        keys = [self.ENCRYPTION_KEY.encode()]
        keys += [k.strip().encode() for k in self.ENCRYPTION_KEY_PREVIOUS.split(",") if k.strip()]
        return keys

    # ========================================================== validation
    @field_validator("TRUSTED_PROXY_CIDRS")
    @classmethod
    def _validate_trusted_proxy_cidrs(cls, value: str) -> str:
        entries = [entry.strip() for entry in value.split(",") if entry.strip()]
        try:
            normalized = [str(ipaddress.ip_network(entry, strict=False)) for entry in entries]
        except ValueError as exc:
            raise ValueError("TRUSTED_PROXY_CIDRS must be a comma-separated list of valid IP networks") from exc
        return ",".join(normalized)

    @property
    def trusted_proxy_networks(self) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
        return tuple(
            ipaddress.ip_network(entry)
            for entry in self.TRUSTED_PROXY_CIDRS.split(",")
            if entry
        )

    @field_validator("ENCRYPTION_KEY")
    @classmethod
    def _validate_fernet(cls, v: str) -> str:
        if v:
            try:
                Fernet(v.encode())
            except Exception as exc:  # pragma: no cover
                raise ValueError("ENCRYPTION_KEY must be a valid 32-byte url-safe base64 Fernet key") from exc
        return v

    @model_validator(mode="after")
    def _enforce_secrets(self) -> Settings:
        env = self.ENVIRONMENT
        if env in ("production", "staging"):
            missing = []
            if len(self.SECRET_KEY) < 32:
                missing.append("SECRET_KEY (>=32 chars)")
            if not self.ENCRYPTION_KEY:
                missing.append("ENCRYPTION_KEY")
            if not self.SUPER_ADMIN_PASSWORD or len(self.SUPER_ADMIN_PASSWORD) < 10 or self.SUPER_ADMIN_PASSWORD == "ChangeMe!Admin2026":
                missing.append("SUPER_ADMIN_PASSWORD (unique value, >=10 chars)")
            if not self.COOKIE_SECURE:
                missing.append("COOKIE_SECURE=True")
            if self.DEBUG:
                missing.append("DEBUG=False")
            if any("localhost" in origin or "127.0.0.1" in origin for origin in self.cors_origins):
                missing.append("CORS_ORIGINS without local development origins")
            if missing:
                raise RuntimeError(
                    f"Refusing to start in {env} — missing/weak settings: {', '.join(missing)}. "
                    "Generate with: python scripts/generate_keys.py"
                )
        else:
            # Development / test convenience: generate ephemeral values but WARN loudly.
            # NOTE: an ephemeral ENCRYPTION_KEY means wallet data will NOT survive a restart —
            # so we persist a generated dev key to .env.dev-keys to keep data readable.
            if len(self.SECRET_KEY) < 32 or not self.ENCRYPTION_KEY:
                self._load_or_create_dev_keys()
            if not self.SUPER_ADMIN_PASSWORD:
                self.SUPER_ADMIN_PASSWORD = "ChangeMe!Admin2026"
        return self

    def _load_or_create_dev_keys(self) -> None:
        dev_file = BASE_DIR / ".env.dev-keys"
        values: dict[str, str] = {}
        if dev_file.exists():
            for line in dev_file.read_text().splitlines():
                if "=" in line and not line.startswith("#"):
                    k, _, v = line.partition("=")
                    values[k.strip()] = v.strip()
        changed = False
        if len(self.SECRET_KEY) < 32:
            self.SECRET_KEY = values.get("SECRET_KEY") or secrets.token_urlsafe(48)
            values["SECRET_KEY"] = self.SECRET_KEY
            changed = True
        if not self.ENCRYPTION_KEY:
            self.ENCRYPTION_KEY = values.get("ENCRYPTION_KEY") or Fernet.generate_key().decode()
            values["ENCRYPTION_KEY"] = self.ENCRYPTION_KEY
            changed = True
        if changed:
            dev_file.write_text(
                "# Auto-generated DEVELOPMENT keys. Do NOT commit. Copy into .env for stability.\n"
                + "".join(f"{k}={v}\n" for k, v in values.items())
            )
        os.environ.setdefault("PAYPULSE_DEV_KEYS_GENERATED", "1")


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    Path(s.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    Path(s.EMAIL_OUTBOX_DIR).mkdir(parents=True, exist_ok=True)
    return s


settings = get_settings()
