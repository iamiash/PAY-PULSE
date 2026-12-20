from __future__ import annotations

from datetime import timedelta

from fastapi import Depends, Query, Request
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.exceptions import AppError, ForbiddenError, UnauthorizedError
from app.core.security import TokenError, decode_token, utcnow
from app.db.database import get_db
from app.db.models import RefreshSession, User
from app.db.models.user import AccountStatus, UserRole
from app.db.schemas.common import PageParams
from app.services import settings_service

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_STR}/auth/token", auto_error=False)

_LAST_SEEN_THROTTLE = timedelta(minutes=5)


def _load_user(db: Session, token: str | None, request: Request) -> User:
    if not token:
        raise UnauthorizedError("Authentication required.", code="not_authenticated")
    try:
        payload = decode_token(token, "access")
    except TokenError as exc:
        raise UnauthorizedError(exc.message, code=exc.code)
    sid = payload.get("sid")
    subject = payload.get("sub")
    if not isinstance(subject, (str, int)):
        raise UnauthorizedError("Invalid token subject.", code="token_invalid")
    try:
        uid = int(subject)
    except (TypeError, ValueError):
        raise UnauthorizedError("Invalid token subject.", code="token_invalid")

    user = (
        db.query(User)
        .options(joinedload(User.preference), joinedload(User.notification_preference))
        .filter(User.id == uid, User.deleted_at.is_(None))
        .first()
    )
    if not user:
        raise UnauthorizedError("Account not found.", code="account_missing")

    # session must still be alive (revocation / force-logout)
    sess = db.query(RefreshSession).filter(RefreshSession.session_id == sid).first()
    if not sess or sess.revoked_at is not None or sess.expires_at <= utcnow():
        raise UnauthorizedError("Session has been signed out.", code="session_revoked")

    if user.account_status == AccountStatus.BANNED:
        raise ForbiddenError("Your account has been banned.", code="account_banned")
    if user.account_status == AccountStatus.SUSPENDED:
        raise ForbiddenError(user.status_reason or "Your account is temporarily suspended.", code="account_suspended")
    if user.account_status == AccountStatus.DEACTIVATED:
        raise ForbiddenError("Your account is deactivated.", code="account_deactivated")

    # e-mail verification gate: pending addresses cannot touch any protected
    # route while the platform setting requires verification (admins exempt)
    if (
        not user.is_admin
        and not user.email_verified
        and bool(settings_service.get(db, "auth.require_email_verification"))
    ):
        raise ForbiddenError("Please verify your e-mail address to continue.", code="email_unverified")

    # maintenance mode blocks non-admins
    if not user.is_admin and bool(settings_service.get(db, "platform.maintenance_mode")):
        raise AppError(str(settings_service.get(db, "platform.maintenance_message")), code="maintenance", status_code=503)

    # throttled last-seen write (no commit per request)
    now = utcnow()
    if user.last_seen_at is None or now - user.last_seen_at > _LAST_SEEN_THROTTLE:
        user.last_seen_at = now
        sess.last_used_at = now
        db.commit()

    request.state.user_id = user.id
    request.state.session_id = sid
    return user


def get_current_user(request: Request, db: Session = Depends(get_db), token: str | None = Depends(oauth2_scheme)) -> User:
    return _load_user(db, token, request)


def get_current_user_optional(request: Request, db: Session = Depends(get_db), token: str | None = Depends(oauth2_scheme)) -> User | None:
    if not token:
        return None
    try:
        return _load_user(db, token, request)
    except (UnauthorizedError, ForbiddenError):
        return None


def require_verified(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> User:
    if not user.email_verified and bool(settings_service.get(db, "auth.require_email_verification")) and not user.is_admin:
        raise ForbiddenError("Please verify your e-mail address to continue.", code="email_unverified")
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if not user.is_admin:
        raise ForbiddenError("Administrative privileges required.", code="admin_required")
    return user


def require_super_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != UserRole.SUPER_ADMIN:
        raise ForbiddenError("Super-administrator privileges required.", code="super_admin_required")
    return user


def require_password_fresh(user: User = Depends(get_current_user)) -> User:
    if user.must_change_password:
        raise ForbiddenError("You must change your password before continuing.", code="password_change_required")
    return user


def page_params(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    sort: str | None = Query(None, description="field or -field"),
    q: str | None = Query(None, max_length=120),
) -> PageParams:
    return PageParams(page=page, page_size=page_size, sort=sort, q=q)
