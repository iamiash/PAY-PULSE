"""Typed, cached access to admin-editable system settings."""
from __future__ import annotations

import json
import threading
import time
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.core.config import settings as env
from app.db.models import SystemSetting
from app.db.models.platform import SettingType

# key: (default, type, group, label, description, is_public)
DEFAULTS: Dict[str, tuple] = {
    "platform.name": ("PAY-PULSE", "string", "general", "Platform name", "Shown in UI and e-mails", True),
    "platform.support_email": ("support@paypulse.app", "string", "general", "Support e-mail", None, True),
    "platform.default_currency": (env.DEFAULT_CURRENCY, "string", "billing", "Default currency", "ISO code for new users", True),
    "platform.default_timezone": (env.DEFAULT_TIMEZONE, "string", "general", "Default timezone", None, True),
    "platform.default_country": (env.DEFAULT_COUNTRY, "string", "general", "Default country", None, True),
    "platform.maintenance_mode": (False, "bool", "general", "Maintenance mode", "Blocks non-admin API access", True),
    "platform.maintenance_message": ("We're performing scheduled maintenance. Back shortly.", "string", "general", "Maintenance message", None, True),
    "auth.allow_registration": (True, "bool", "security", "Allow public registration", None, True),
    "auth.require_email_verification": (True, "bool", "security", "Require e-mail verification", "Users must verify before full access", True),
    "auth.max_failed_login_attempts": (env.MAX_FAILED_LOGIN_ATTEMPTS, "int", "security", "Max failed logins", "Before temporary lockout", False),
    "auth.lockout_minutes": (env.ACCOUNT_LOCKOUT_MINUTES, "int", "security", "Lockout duration (min)", None, False),
    "auth.access_token_minutes": (env.ACCESS_TOKEN_EXPIRE_MINUTES, "int", "security", "Access token lifetime (min)", None, False),
    "auth.refresh_token_days": (env.REFRESH_TOKEN_EXPIRE_DAYS, "int", "security", "Refresh token lifetime (days)", None, False),
    "auth.admin_mfa_required": (env.ADMIN_MFA_REQUIRED, "bool", "security", "Require MFA for admins", None, False),
    "auth.password_min_length": (env.PASSWORD_MIN_LENGTH, "int", "security", "Minimum password length", None, True),
    "billing.reminder_days": (env.REMINDER_DAYS_DEFAULT, "string", "billing", "Default reminder days", "Comma-separated, e.g. 7,3,1", True),
    "billing.trial_reminder_days": ("3,1", "string", "billing", "Trial-end reminder days", None, True),
    "billing.budget_alert_pct": (80, "int", "billing", "Budget alert threshold %", None, True),
    "billing.auto_expire_after_days": (0, "int", "billing", "Auto-expire grace (days)", "0 = expire on the billing date", False),
    "billing.monthly_digest_day": (1, "int", "billing", "Monthly digest day", "Day of month to e-mail summaries", False),
    "email.enabled": (True, "bool", "email", "E-mail sending enabled", "Master switch", False),
    "ui.show_landing_stats": (True, "bool", "ui", "Show live stats on landing", None, True),
    "ui.announcement_banner": ("", "string", "ui", "Global announcement banner", "Empty = hidden", True),
    "ui.default_theme": ("system", "string", "ui", "Default theme", "light | dark | system", True),
    "limits.max_subscriptions_per_user": (500, "int", "limits", "Max subscriptions per user", None, False),
    "limits.max_payment_methods_per_user": (30, "int", "limits", "Max payment methods per user", None, False),
    "limits.max_upload_mb": (env.MAX_UPLOAD_MB, "int", "limits", "Max avatar upload (MB)", None, True),
}

_cache: Dict[str, Any] = {}
_cache_at = 0.0
_lock = threading.Lock()
CACHE_TTL = 15.0


def _cast(raw: str, vtype: str) -> Any:
    if vtype == "bool":
        return str(raw).lower() in ("1", "true", "yes", "on")
    if vtype == "int":
        return int(float(raw))
    if vtype == "float":
        return float(raw)
    if vtype == "json":
        return json.loads(raw)
    return raw


def _serialize(value: Any, vtype: str) -> str:
    if vtype == "bool":
        return "true" if bool(value) else "false"
    if vtype == "json":
        return json.dumps(value)
    return str(value)


def ensure_defaults(db: Session) -> int:
    existing = {s.key for s in db.query(SystemSetting.key).all()}
    created = 0
    for key, (default, vtype, group, label, desc, public) in DEFAULTS.items():
        if key not in existing:
            db.add(
                SystemSetting(
                    key=key, value=_serialize(default, vtype), value_type=SettingType(vtype), group=group,
                    label=label, description=desc, is_public=public, is_editable=True,
                )
            )
            created += 1
    if created:
        db.commit()
    invalidate()
    return created


def invalidate() -> None:
    global _cache_at
    with _lock:
        _cache.clear()
        _cache_at = 0.0


def all_settings(db: Session) -> Dict[str, Any]:
    global _cache_at
    now = time.time()
    with _lock:
        if _cache and now - _cache_at < CACHE_TTL:
            return dict(_cache)
    rows = db.query(SystemSetting).all()
    data = {r.key: _cast(r.value, r.value_type.value) for r in rows}
    for key, (default, *_rest) in DEFAULTS.items():
        data.setdefault(key, default)
    with _lock:
        _cache.clear()
        _cache.update(data)
        _cache_at = now
    return dict(data)


def get(db: Session, key: str, default: Any = None) -> Any:
    return all_settings(db).get(key, default if default is not None else DEFAULTS.get(key, (None,))[0])


def public_settings(db: Session) -> Dict[str, Any]:
    data = all_settings(db)
    return {k: v for k, v in data.items() if DEFAULTS.get(k, (None, None, None, None, None, False))[5]}


def rows(db: Session) -> List[SystemSetting]:
    return db.query(SystemSetting).order_by(SystemSetting.group, SystemSetting.key).all()


def update_many(db: Session, values: Dict[str, Any], actor_id: int | None) -> Dict[str, Any]:
    changed: Dict[str, Any] = {}
    for key, value in values.items():
        row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
        if not row or not row.is_editable:
            continue
        vtype = row.value_type.value
        try:
            new_raw = _serialize(_cast(_serialize(value, vtype), vtype), vtype)
        except Exception:
            continue
        if new_raw != row.value:
            changed[key] = {"old": _cast(row.value, vtype), "new": _cast(new_raw, vtype)}
            row.value = new_raw
            row.updated_by_user_id = actor_id
    invalidate()
    return changed
