"""Authentication domain logic: login w/ lockout, sessions, refresh rotation, revocation, tokens."""
from __future__ import annotations

import json
import uuid
from datetime import timedelta
from typing import List, Tuple

from fastapi import Request
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.events import force_logout, publish
from app.core.exceptions import ForbiddenError, UnauthorizedError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    decrypt_sensitive_data,
    hash_token,
    utcnow,
    verify_password,
    verify_totp,
)
from app.db.models import RefreshSession, SecurityEvent, User, UserPreference
from app.db.models.audit import SecuritySeverity
from app.db.models.user import AccountStatus
from app.services import settings_service

STATUS_MESSAGES = {
    AccountStatus.BANNED: "Your account has been permanently banned.",
    AccountStatus.SUSPENDED: "Your account is temporarily suspended. Contact support.",
    AccountStatus.DEACTIVATED: "Your account is deactivated. Sign in to reactivate or contact support.",
    AccountStatus.DELETED: "This account no longer exists.",
}


def _ip(request: Request | None) -> str | None:
    return getattr(request.state, "client_ip", None) if request else None


def _ua(request: Request | None) -> str | None:
    return request.headers.get("user-agent", "")[:255] if request else None


def device_label_from_ua(ua: str | None) -> str:
    if not ua:
        return "Unknown device"
    ua_l = ua.lower()
    os_ = "Windows" if "windows" in ua_l else "macOS" if "mac os" in ua_l else "Android" if "android" in ua_l else "iOS" if ("iphone" in ua_l or "ipad" in ua_l) else "Linux" if "linux" in ua_l else "Unknown OS"
    br = "Edge" if "edg/" in ua_l else "Chrome" if "chrome" in ua_l else "Firefox" if "firefox" in ua_l else "Safari" if "safari" in ua_l else "Browser"
    return f"{br} on {os_}"


def find_user_by_identifier(db: Session, identifier: str) -> User | None:
    ident = identifier.strip()
    return (
        db.query(User)
        .filter(or_(User.email == ident.lower(), User.public_id == ident.upper()), User.deleted_at.is_(None))
        .first()
    )


def record_security_event(
    db: Session, *, event_type: str, severity: SecuritySeverity, description: str, user: User | None = None,
    identifier: str | None = None, request: Request | None = None,
) -> SecurityEvent:
    ev = SecurityEvent(
        user_id=user.id if user else None, identifier_attempted=identifier, event_type=event_type, severity=severity,
        description=description, ip_address=_ip(request), user_agent=_ua(request), created_at=utcnow(),
    )
    db.add(ev)
    publish("security.event", payload={"event_type": event_type, "severity": severity.value}, admin_only=True)
    return ev


def ensure_status_allows_login(db: Session, user: User) -> None:
    if (
        not user.is_admin
        and not user.email_verified
        and bool(settings_service.get(db, "auth.require_email_verification"))
    ):
        raise ForbiddenError("Please verify your e-mail address to continue.", code="email_unverified")
    if user.account_status in STATUS_MESSAGES:
        raise ForbiddenError(STATUS_MESSAGES[user.account_status], code=f"account_{user.account_status.value.lower()}")
    locked_until = user.locked_until
    if locked_until is not None and locked_until > utcnow():
        mins = int((locked_until - utcnow()).total_seconds() // 60) + 1
        raise ForbiddenError(f"Too many failed attempts. Try again in {mins} minute(s).", code="account_locked")


def authenticate(db: Session, identifier: str, password: str, request: Request | None) -> User:
    user = find_user_by_identifier(db, identifier)
    if not user or not verify_password(password, user.hashed_password):
        if user:
            max_attempts = int(settings_service.get(db, "auth.max_failed_login_attempts"))
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= max_attempts:
                user.locked_until = utcnow() + timedelta(minutes=int(settings_service.get(db, "auth.lockout_minutes")))
                user.failed_login_attempts = 0
                record_security_event(
                    db, event_type="ACCOUNT_LOCKED", severity=SecuritySeverity.HIGH,
                    description=f"Account locked after {max_attempts} failed sign-in attempts.", user=user, identifier=identifier, request=request,
                )
            else:
                record_security_event(
                    db, event_type="FAILED_LOGIN", severity=SecuritySeverity.LOW if user.failed_login_attempts < 3 else SecuritySeverity.MEDIUM,
                    description=f"Failed sign-in attempt #{user.failed_login_attempts}.", user=user, identifier=identifier, request=request,
                )
        else:
            record_security_event(
                db, event_type="FAILED_LOGIN_UNKNOWN", severity=SecuritySeverity.LOW,
                description="Sign-in attempt for unknown identifier.", identifier=identifier[:254], request=request,
            )
        db.commit()
        raise UnauthorizedError("Invalid User ID / e-mail or password.", code="invalid_credentials")
    ensure_status_allows_login(db, user)
    return user


def verify_mfa_if_required(db: Session, user: User, code: str | None) -> None:
    if not user.mfa_enabled:
        if user.is_admin and bool(settings_service.get(db, "auth.admin_mfa_required")):
            raise ForbiddenError("Administrators must enrol MFA before signing in.", code="mfa_enrolment_required")
        return
    if not code:
        raise UnauthorizedError("MFA code required.", code="mfa_required")
    secret = decrypt_sensitive_data(user.totp_secret_enc or "")
    if verify_totp(secret, code):
        return
    # backup codes
    try:
        codes: List[str] = json.loads(user.backup_codes_hash or "[]")
    except Exception:
        codes = []
    h = hash_token(code.strip())
    if h in codes:
        codes.remove(h)
        user.backup_codes_hash = json.dumps(codes)
        return
    record_security_event(db, event_type="MFA_FAILED", severity=SecuritySeverity.MEDIUM, description="Invalid MFA code.", user=user)
    db.commit()
    raise UnauthorizedError("Invalid MFA code.", code="mfa_invalid")


def create_session(db: Session, user: User, request: Request | None, device_label: str | None = None) -> Tuple[str, str, RefreshSession]:
    sid = uuid.uuid4().hex
    refresh_raw, expires = create_refresh_token(user.id, sid)
    sess = RefreshSession(
        session_id=sid, user_id=user.id, token_hash=hash_token(refresh_raw), user_agent=_ua(request), ip_address=_ip(request),
        device_label=device_label or device_label_from_ua(_ua(request)), expires_at=expires, last_used_at=utcnow(),
        is_admin_session=user.is_admin,
    )
    db.add(sess)
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = utcnow()
    user.last_seen_at = utcnow()
    db.flush()
    access = create_access_token(user.id, user.role.value, sid, {"pid": user.public_id})
    return access, refresh_raw, sess


def rotate_refresh(db: Session, raw_refresh: str, request: Request | None) -> Tuple[str, str, User, RefreshSession]:
    payload = decode_token(raw_refresh, expected_type="refresh")
    sess = db.query(RefreshSession).filter(RefreshSession.session_id == payload.get("sid")).first()
    if not sess or sess.revoked_at is not None or sess.expires_at <= utcnow():
        raise UnauthorizedError("Session expired. Please sign in again.", code="session_expired")
    if sess.token_hash != hash_token(raw_refresh):
        # Reuse of an old refresh token → possible theft. Revoke the whole session.
        sess.revoked_at = utcnow()
        sess.revoked_reason = "refresh_reuse_detected"
        record_security_event(
            db, event_type="REFRESH_TOKEN_REUSE", severity=SecuritySeverity.CRITICAL,
            description="A previously rotated refresh token was replayed; session revoked.", user=sess.user, request=request,
        )
        db.commit()
        raise UnauthorizedError("Session invalidated for security reasons. Please sign in again.", code="session_revoked")
    user = sess.user
    ensure_status_allows_login(db, user)
    new_raw, expires = create_refresh_token(user.id, sess.session_id)
    sess.token_hash = hash_token(new_raw)
    sess.expires_at = expires
    sess.last_used_at = utcnow()
    sess.ip_address = _ip(request) or sess.ip_address
    user.last_seen_at = utcnow()
    access = create_access_token(user.id, user.role.value, sess.session_id, {"pid": user.public_id})
    return access, new_raw, user, sess


def revoke_session(db: Session, sess: RefreshSession, reason: str) -> None:
    if sess.revoked_at is None:
        sess.revoked_at = utcnow()
        sess.revoked_reason = reason


def revoke_all_sessions(db: Session, user_id: int, reason: str, except_session_id: str | None = None) -> int:
    q = db.query(RefreshSession).filter(RefreshSession.user_id == user_id, RefreshSession.revoked_at.is_(None))
    if except_session_id:
        q = q.filter(RefreshSession.session_id != except_session_id)
    n = 0
    for s in q.all():
        revoke_session(db, s, reason)
        n += 1
    if n and not except_session_id:
        force_logout(user_id, reason)
    return n


def active_sessions(db: Session, user_id: int) -> List[RefreshSession]:
    return (
        db.query(RefreshSession)
        .filter(RefreshSession.user_id == user_id, RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > utcnow())
        .order_by(RefreshSession.last_used_at.desc())
        .all()
    )


def ensure_preferences(db: Session, user: User, currency: str | None = None, tz: str | None = None) -> UserPreference:
    if user.preference is None:
        pref = UserPreference(
            user_id=user.id,
            currency=(currency or settings_service.get(db, "platform.default_currency") or settings.DEFAULT_CURRENCY),
            timezone=(tz or settings_service.get(db, "platform.default_timezone") or settings.DEFAULT_TIMEZONE),
            locale=settings.DEFAULT_LOCALE,
            theme=str(settings_service.get(db, "ui.default_theme") or "system"),
            default_reminder_days=str(settings_service.get(db, "billing.reminder_days") or settings.REMINDER_DAYS_DEFAULT),
        )
        db.add(pref)
        db.flush()
        user.preference = pref
    return user.preference
