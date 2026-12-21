from __future__ import annotations

import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.events import publish
from app.core.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError
from app.core.rate_limit import AUTH_LIMIT, rate_limit
from app.core.security import (
    generate_opaque_token,
    generate_public_id,
    get_password_hash,
    hash_token,
    password_score,
    utcnow,
    validate_password_strength,
    verify_password,
)
from app.db.database import get_db
from app.db.models import EmailToken, RefreshSession, User
from app.db.models.audit import SecuritySeverity
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.user import AccountStatus, EmailTokenPurpose, UserRole
from app.db.schemas import (
    ForgotPasswordReq,
    LoginRequest,
    Message,
    PasswordStrengthOut,
    PasswordStrengthReq,
    RegistrationResponse,
    ResendUserIdReq,
    ResendVerificationReq,
    ResetPasswordReq,
    SessionOut,
    TokenPair,
    UserOut,
    UserRegister,
    VerifyEmailReq,
)
from app.services import auth_service, settings_service
from app.services.audit_service import record_audit
from app.services.email_service import email_service
from app.services.notification_service import notify

router = APIRouter()


# ----------------------------------------------------------------- helpers
def _set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=settings.REFRESH_COOKIE_NAME, value=token, httponly=True, secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE, max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400, path=settings.API_V1_STR,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(settings.REFRESH_COOKIE_NAME, path=settings.API_V1_STR)


def _validate_cookie_request_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin and origin not in settings.cors_origins:
        raise ForbiddenError("Request origin is not allowed.", code="origin_not_allowed")


def _token_pair(access: str, refresh: str, sess: RefreshSession, user: User, response: Response) -> TokenPair:
    _set_refresh_cookie(response, refresh)
    return TokenPair(
        access_token=access, expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        session_id=sess.session_id, user=UserOut.model_validate(user),
    )


def _issue_email_token(db: Session, user: User, purpose: EmailTokenPurpose, hours: float, payload: str | None, request: Request) -> str:
    # invalidate previous unused tokens of same purpose
    db.query(EmailToken).filter(EmailToken.user_id == user.id, EmailToken.purpose == purpose, EmailToken.used_at.is_(None)).update(
        {"used_at": utcnow()}
    )
    raw = generate_opaque_token(32)
    db.add(
        EmailToken(
            user_id=user.id, token_hash=hash_token(raw), purpose=purpose, payload=payload,
            expires_at=utcnow() + timedelta(hours=hours), requested_ip=getattr(request.state, "client_ip", None),
        )
    )
    return raw


def _generate_otp() -> str:
    """6-digit code carried in EmailToken.payload for EMAIL_VERIFY tokens."""
    return f"{secrets.randbelow(1_000_000):06d}"


def _consume_email_token(db: Session, raw: str, purpose: EmailTokenPurpose) -> EmailToken:
    tok = db.query(EmailToken).filter(EmailToken.token_hash == hash_token(raw), EmailToken.purpose == purpose).first()
    if not tok or tok.used_at is not None or tok.expires_at <= utcnow():
        raise AppError("This link is invalid or has expired. Please request a new one.", code="token_expired", status_code=400)
    tok.used_at = utcnow()
    return tok


# ---------------------------------------------------------------- register
@router.post(
    "/register",
    response_model=RegistrationResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.register"))],
)
def register(request: Request, body: UserRegister, db: Session = Depends(get_db)):
    if not bool(settings_service.get(db, "auth.allow_registration")):
        raise ForbiddenError("Public registration is currently disabled.", code="registration_disabled")
    if db.query(User.id).filter(User.email == body.email).first():
        raise ConflictError("An account with this e-mail already exists.", code="email_taken")

    # unique public id
    for _ in range(10):
        pid = generate_public_id("PP")
        if not db.query(User.id).filter(User.public_id == pid).first():
            break

    require_verify = bool(settings_service.get(db, "auth.require_email_verification"))
    user = User(
        public_id=pid, full_name=body.full_name, email=body.email, hashed_password=get_password_hash(body.password),
        dob=body.dob, contact_no=body.contact_no, address=body.address,
        country=body.country or str(settings_service.get(db, "platform.default_country")),
        role=UserRole.USER, account_status=AccountStatus.PENDING_VERIFICATION if require_verify else AccountStatus.ACTIVE,
        email_verified=False, password_changed_at=utcnow(),
    )
    db.add(user)
    db.flush()
    auth_service.ensure_preferences(db, user, body.preferred_currency, body.timezone)

    otp = _generate_otp()
    raw_verify = _issue_email_token(db, user, EmailTokenPurpose.EMAIL_VERIFY, settings.EMAIL_VERIFY_TOKEN_HOURS, otp, request)
    result = email_service.send_welcome(user.email, user.full_name, user.public_id, raw_verify, otp)

    notify(
        db, user, title="Welcome to PAY-PULSE",
        message=f"Your permanent User ID is {user.public_id}. Add your first subscription to start tracking renewals.",
        category=NotificationCategory.ACCOUNT, action_url="/subscriptions?new=1", respect_inapp_pref=False,
    )
    record_audit(db, action="USER_REGISTERED", resource_type="USER", actor=user, resource_id=user.public_id, request=request,
                 metadata={"email_delivery": result.delivery})
    db.commit()
    publish("user.registered", payload={"user_id": user.public_id, "name": user.full_name}, admin_only=True)

    return RegistrationResponse(
        message="Account created. Save your User ID — you'll use it to sign in.",
        user_id=user.public_id, email=user.email, email_sent=result.ok, email_delivery=result.delivery,
        verification_required=require_verify,
    )


@router.post("/password-strength", response_model=PasswordStrengthOut)
def password_strength(body: PasswordStrengthReq):
    ok, msg = validate_password_strength(body.password)
    suggestions = []
    if len(body.password) < 12:
        suggestions.append("Use 12+ characters for a stronger password.")
    if body.password and body.password.lower() == body.password:
        suggestions.append("Mix upper and lower case.")
    if not any(c.isdigit() for c in body.password):
        suggestions.append("Add a number.")
    if body.password.isalnum():
        suggestions.append("Add a symbol like ! or #.")
    return PasswordStrengthOut(score=password_score(body.password), valid=ok, message=msg or "Strong password.", suggestions=suggestions)


# ------------------------------------------------------------------- login
@router.post(
    "/login",
    response_model=TokenPair,
    dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.login"))],
)
def login(request: Request, response: Response, body: LoginRequest, db: Session = Depends(get_db)):
    identifier = body.identifier or body.user_id or body.email or ""
    user = auth_service.authenticate(db, identifier, body.password, request)
    auth_service.verify_mfa_if_required(db, user, body.mfa_code)
    auth_service.ensure_preferences(db, user)
    access, refresh, sess = auth_service.create_session(db, user, request, body.device_label)
    record_audit(db, action="USER_LOGIN", resource_type="SESSION", actor=user, resource_id=sess.session_id, request=request,
                 metadata={"device": sess.device_label})
    db.commit()
    publish("session.created", user_id=user.id, payload={"session_id": sess.session_id, "device": sess.device_label})
    return _token_pair(access, refresh, sess, user, response)


@router.post(
    "/admin/login",
    response_model=TokenPair,
    dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.admin_login"))],
)
def admin_login(request: Request, response: Response, body: LoginRequest, db: Session = Depends(get_db)):
    """Isolated admin sign-in: rejects non-admins before password verification leaks anything."""
    identifier = body.identifier or body.user_id or body.email or ""
    user = auth_service.find_user_by_identifier(db, identifier)
    if not user or not user.is_admin:
        auth_service.record_security_event(
            db, event_type="ADMIN_LOGIN_DENIED", severity=SecuritySeverity.MEDIUM,
            description="Admin console sign-in attempted with a non-admin identifier.", identifier=identifier[:254], request=request,
        )
        db.commit()
        raise UnauthorizedError("Invalid administrator credentials.", code="invalid_credentials")
    user = auth_service.authenticate(db, identifier, body.password, request)
    auth_service.verify_mfa_if_required(db, user, body.mfa_code)
    auth_service.ensure_preferences(db, user)
    access, refresh, sess = auth_service.create_session(db, user, request, body.device_label or "Admin console")
    record_audit(db, action="ADMIN_LOGIN", resource_type="SESSION", actor=user, resource_id=sess.session_id, request=request)
    db.commit()
    publish("admin.login", payload={"admin": user.public_id}, admin_only=True)
    return _token_pair(access, refresh, sess, user, response)


@router.post("/token", include_in_schema=False)
def oauth_token(request: Request, response: Response, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    """OAuth2 password flow for Swagger's Authorize button."""
    user = auth_service.authenticate(db, form.username, form.password, request)
    auth_service.verify_mfa_if_required(db, user, None)
    auth_service.ensure_preferences(db, user)
    access, refresh, sess = auth_service.create_session(db, user, request, "Swagger UI")
    db.commit()
    _set_refresh_cookie(response, refresh)
    return {"access_token": access, "token_type": "bearer"}


# ----------------------------------------------------------------- refresh
@router.post("/refresh", response_model=TokenPair)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    _validate_cookie_request_origin(request)
    raw = request.cookies.get(settings.REFRESH_COOKIE_NAME)
    if not raw:
        raise UnauthorizedError("No refresh token.", code="refresh_missing")
    access, new_raw, user, sess = auth_service.rotate_refresh(db, raw, request)
    db.commit()
    return _token_pair(access, new_raw, sess, user, response)


@router.post("/logout", response_model=Message)
def logout(request: Request, response: Response, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    sid = request.state.session_id
    sess = db.query(RefreshSession).filter(RefreshSession.session_id == sid).first()
    if sess:
        auth_service.revoke_session(db, sess, "user_logout")
    record_audit(db, action="USER_LOGOUT", resource_type="SESSION", actor=user, resource_id=sid, request=request)
    db.commit()
    _clear_refresh_cookie(response)
    publish("session.revoked", user_id=user.id, payload={"session_id": sid})
    return Message(message="Signed out.")


@router.post("/logout-all", response_model=Message)
def logout_all(request: Request, response: Response, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = auth_service.revoke_all_sessions(db, user.id, "user_logout_all")
    record_audit(db, action="USER_LOGOUT_ALL", resource_type="SESSION", actor=user, request=request, metadata={"revoked": n})
    db.commit()
    _clear_refresh_cookie(response)
    return Message(message=f"Signed out of {n} session(s).")


# ---------------------------------------------------------------- sessions
@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    cur = request.state.session_id
    out = []
    for s in auth_service.active_sessions(db, user.id):
        o = SessionOut.model_validate(s)
        o.is_current = s.session_id == cur
        out.append(o)
    return out


@router.delete("/sessions/{session_id}", response_model=Message)
def revoke_one_session(session_id: str, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    sess = db.query(RefreshSession).filter(RefreshSession.session_id == session_id, RefreshSession.user_id == user.id).first()
    if not sess:
        raise NotFoundError("Session not found.")
    auth_service.revoke_session(db, sess, "user_revoked")
    record_audit(db, action="SESSION_REVOKED", resource_type="SESSION", actor=user, resource_id=session_id, request=request)
    db.commit()
    publish("session.revoked", user_id=user.id, payload={"session_id": session_id})
    return Message(message="Session signed out.")


# -------------------------------------------------------------------- me
@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return UserOut.model_validate(user)


# ---------------------------------------------------------- e-mail verify
@router.post(
    "/verify-email",
    response_model=Message,
    dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.verify_email"))],
)
def verify_email(request: Request, body: VerifyEmailReq, db: Session = Depends(get_db)):
    if body.token:
        return _verify(request, body.token, db)
    return _verify_with_code(request, str(body.email), body.code, db)


@router.get(
    "/verify-email",
    response_model=Message,
    dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.verify_email"))],
)
def verify_email_get(request: Request, token: str, db: Session = Depends(get_db)):
    return _verify(request, token, db)


def _verify(request: Request, raw: str, db: Session) -> Message:
    tok = db.query(EmailToken).filter(EmailToken.token_hash == hash_token(raw)).first()
    if not tok or tok.used_at is not None or tok.expires_at <= utcnow():
        raise AppError("This verification link is invalid or has expired.", code="token_expired", status_code=400)
    tok.used_at = utcnow()
    return _finalize_verify(request, tok, db)


def _verify_with_code(request: Request, email: str, code: str | None, db: Session) -> Message:
    """Activate an account from the 6-digit code shipped in the welcome e-mail."""
    user = db.query(User).filter(User.email == email.lower(), User.deleted_at.is_(None)).first()
    tok = None
    if user:
        tok = (
            db.query(EmailToken)
            .filter(
                EmailToken.user_id == user.id,
                EmailToken.purpose == EmailTokenPurpose.EMAIL_VERIFY,
                EmailToken.used_at.is_(None),
            )
            .order_by(EmailToken.id.desc())
            .first()
        )
    if not tok or tok.expires_at <= utcnow() or not tok.payload or not code or not secrets.compare_digest(tok.payload, code):
        raise AppError("This verification code is invalid or has expired.", code="token_expired", status_code=400)
    tok.used_at = utcnow()
    return _finalize_verify(request, tok, db)


def _finalize_verify(request: Request, tok: EmailToken, db: Session) -> Message:
    user = tok.user
    if tok.purpose == EmailTokenPurpose.EMAIL_CHANGE and tok.payload:
        if db.query(User.id).filter(User.email == tok.payload, User.id != user.id).first():
            raise ConflictError("That e-mail is now used by another account.", code="email_taken")
        old = user.email
        user.email = tok.payload
        record_audit(db, action="EMAIL_CHANGED", resource_type="USER", actor=user, request=request, before={"email": old}, after={"email": user.email})
        msg = "Your e-mail address has been updated."
    elif tok.purpose == EmailTokenPurpose.EMAIL_VERIFY:
        msg = "E-mail verified. Welcome aboard!"
    else:
        raise AppError("Unsupported token.", code="token_invalid", status_code=400)
    user.email_verified = True
    user.email_verified_at = utcnow()
    if user.account_status == AccountStatus.PENDING_VERIFICATION:
        user.account_status = AccountStatus.ACTIVE
    notify(db, user, title="E-mail verified ?", message="Your e-mail address is confirmed. Reminders and reports are now enabled.",
           category=NotificationCategory.ACCOUNT, respect_inapp_pref=False)
    record_audit(db, action="EMAIL_VERIFIED", resource_type="USER", actor=user, request=request)
    db.commit()
    publish("user.updated", user_id=user.id, payload={"email_verified": True, "account_status": user.account_status.value})
    return Message(message=msg)


@router.post(
    "/resend-verification",
    response_model=Message,
    dependencies=[Depends(rate_limit("3/minute", scope="auth.resend_verification"))],
)
def resend_verification(request: Request, body: ResendVerificationReq, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email.lower(), User.deleted_at.is_(None)).first()
    if user and not user.email_verified:
        otp = _generate_otp()
        raw = _issue_email_token(db, user, EmailTokenPurpose.EMAIL_VERIFY, settings.EMAIL_VERIFY_TOKEN_HOURS, otp, request)
        email_service.send_verification(user.email, user.full_name, raw, otp)
        db.commit()
    return Message(message="If that e-mail is registered and unverified, a new code and link have been sent.")


@router.post(
    "/resend-user-id",
    response_model=Message,
    dependencies=[Depends(rate_limit("3/minute", scope="auth.resend_user_id"))],
)
def resend_user_id(request: Request, body: ResendUserIdReq, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email.lower(), User.deleted_at.is_(None)).first()
    if user:
        email_service.send_user_id_reminder(user.email, user.full_name, user.public_id)
        record_audit(db, action="USER_ID_RESENT", resource_type="USER", actor=user, request=request)
        db.commit()
    return Message(message="If that e-mail is registered, we've sent the User ID to it.")


# ------------------------------------------------------------- passwords
@router.post(
    "/forgot-password",
    response_model=Message,
    dependencies=[Depends(rate_limit("3/minute", scope="auth.forgot_password"))],
)
def forgot_password(request: Request, body: ForgotPasswordReq, db: Session = Depends(get_db)):
    minutes = max(1, int(settings.PASSWORD_RESET_TOKEN_HOURS * 60))
    # Identical response for known and unknown addresses: this endpoint must
    # not act as an account-enumeration oracle.
    generic = Message(message=f"If an account exists with that e-mail address, a reset link has been sent. It expires in {minutes} minutes.")
    user = db.query(User).filter(User.email == body.email.lower(), User.deleted_at.is_(None)).first()
    if not user or user.account_status in (AccountStatus.BANNED, AccountStatus.DELETED):
        return generic
    raw = _issue_email_token(db, user, EmailTokenPurpose.PASSWORD_RESET, settings.PASSWORD_RESET_TOKEN_HOURS, None, request)
    email_service.send_password_reset(user.email, user.full_name, raw)
    auth_service.record_security_event(db, event_type="PASSWORD_RESET_REQUESTED", severity=SecuritySeverity.LOW,
                                       description="Password reset link requested.", user=user, request=request)
    record_audit(db, action="PASSWORD_RESET_REQUESTED", resource_type="USER", actor=user, request=request)
    db.commit()
    return generic


@router.post(
    "/reset-password",
    response_model=Message,
    dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.reset_password"))],
)
def reset_password(request: Request, response: Response, body: ResetPasswordReq, db: Session = Depends(get_db)):
    tok = _consume_email_token(db, body.token, EmailTokenPurpose.PASSWORD_RESET)
    user = tok.user
    if verify_password(body.new_password, user.hashed_password):
        raise AppError("New password must differ from your current password.", code="password_reused", status_code=400)
    user.hashed_password = get_password_hash(body.new_password)
    user.password_changed_at = utcnow()
    user.must_change_password = False
    user.failed_login_attempts = 0
    user.locked_until = None
    auth_service.revoke_all_sessions(db, user.id, "password_reset")
    email_service.send_password_changed(user.email, user.full_name, getattr(request.state, "client_ip", None))
    notify(db, user, title="Password changed", message="Your password was reset. All other sessions were signed out.",
           category=NotificationCategory.SECURITY, priority=NotificationPriority.HIGH, respect_inapp_pref=False)
    record_audit(db, action="PASSWORD_RESET", resource_type="USER", actor=user, request=request)
    db.commit()
    _clear_refresh_cookie(response)
    return Message(message="Password updated. Sign in with your new password.")


@router.get("/reset-password/validate", response_model=Message)
def validate_reset_token(token: str, db: Session = Depends(get_db)):
    tok = db.query(EmailToken).filter(EmailToken.token_hash == hash_token(token), EmailToken.purpose == EmailTokenPurpose.PASSWORD_RESET).first()
    if not tok or tok.used_at is not None or tok.expires_at <= utcnow():
        raise AppError("This reset link is invalid or has expired.", code="token_expired", status_code=400)
    return Message(message="Token valid.")