from __future__ import annotations

import json
import secrets
import uuid
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, Depends, File, Request, Response, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.events import publish
from app.core.exceptions import AppError, ConflictError, ForbiddenError
from app.core.security import (
    decrypt_sensitive_data,
    encrypt_sensitive_data,
    generate_backup_codes,
    generate_opaque_token,
    generate_totp_secret,
    get_password_hash,
    hash_token,
    totp_provisioning_uri,
    utcnow,
    verify_password,
    verify_totp,
)
from app.db.database import get_db
from app.db.models import EmailToken, Notification, PaymentMethod, Subscription, User
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.subscription import SubscriptionStatus
from app.db.models.user import AccountStatus, EmailTokenPurpose
from app.db.schemas import (
    ChangeEmailReq,
    ChangePasswordReq,
    DeleteAccountReq,
    Message,
    MfaDisableReq,
    MfaEnableOut,
    MfaSetupOut,
    MfaVerifyReq,
    NotificationPrefsOut,
    NotificationPrefsUpdate,
    PreferencesOut,
    PreferencesUpdate,
    UserDashboardSummary,
    UserOut,
    UserUpdate,
    VerifyCredentialsReq,
)
from app.services import auth_service, settings_service
from app.services.audit_service import record_audit, snapshot
from app.services.email_service import email_service
from app.services.notification_service import get_prefs, notify, unread_count
from app.services.subscription_service import monthly_cost_of, to_user_currency

router = APIRouter()
_PROFILE_FIELDS = ("full_name", "contact_no", "address", "country", "dob")


@router.get("/me", response_model=UserOut)
def get_profile(user: User = Depends(get_current_user)):
    return UserOut.model_validate(user)


@router.patch("/me", response_model=UserOut)
def update_profile(body: UserUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    before = snapshot(user, _PROFILE_FIELDS)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(user, k, v)
    record_audit(db, action="PROFILE_UPDATED", resource_type="USER", actor=user, request=request, before=before, after=snapshot(user, _PROFILE_FIELDS))
    db.commit()
    publish("user.updated", user_id=user.id, payload={"fields": list(body.model_dump(exclude_unset=True).keys())})
    return UserOut.model_validate(user)


# ---------------------------------------------------------------- summary
@router.get("/me/summary", response_model=UserDashboardSummary)
def dashboard_summary(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    cur = user.preference.currency if user.preference else settings.DEFAULT_CURRENCY
    subs = db.query(Subscription).filter(Subscription.user_id == user.id, Subscription.deleted_at.is_(None)).all()
    live = [s for s in subs if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL)]
    monthly = sum(to_user_currency(db, monthly_cost_of(s), s.currency, cur) for s in live)
    today = utcnow().date()
    upcoming = [s for s in live if 0 <= (s.next_billing_date - today).days <= 7]
    up_amt = sum(to_user_currency(db, float(s.cost), s.currency, cur) for s in upcoming)
    cap = user.preference.monthly_budget_cap if user.preference else None
    return UserDashboardSummary(
        active_subscriptions=sum(1 for s in live if s.status == SubscriptionStatus.ACTIVE),
        trial_subscriptions=sum(1 for s in live if s.status == SubscriptionStatus.TRIAL),
        monthly_spend=round(monthly, 2), yearly_projection=round(monthly * 12, 2),
        upcoming_7d_count=len(upcoming), upcoming_7d_amount=round(up_amt, 2),
        unread_notifications=unread_count(db, user.id),
        payment_methods=db.query(func.count(PaymentMethod.id)).filter(PaymentMethod.user_id == user.id, PaymentMethod.deleted_at.is_(None)).scalar() or 0,
        budget_used_pct=round(monthly / cap * 100, 1) if cap else None, currency=cur,
    )


# ------------------------------------------------------------ preferences
@router.get("/me/preferences", response_model=PreferencesOut)
def get_preferences(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return PreferencesOut.model_validate(auth_service.ensure_preferences(db, user))


@router.patch("/me/preferences", response_model=PreferencesOut)
def update_preferences(body: PreferencesUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    pref = auth_service.ensure_preferences(db, user)
    data = body.model_dump(exclude_unset=True)
    before = {k: getattr(pref, k) for k in data}
    for k, v in data.items():
        setattr(pref, k, v)
    record_audit(db, action="PREFERENCES_UPDATED", resource_type="USER", actor=user, request=request, before=before, after=data)
    db.commit()
    publish("preferences.updated", user_id=user.id, payload=data)
    return PreferencesOut.model_validate(pref)


@router.get("/me/notification-preferences", response_model=NotificationPrefsOut)
def get_notification_prefs(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = get_prefs(db, user)
    db.commit()
    return NotificationPrefsOut.model_validate(p)


@router.patch("/me/notification-preferences", response_model=NotificationPrefsOut)
def update_notification_prefs(body: NotificationPrefsUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = get_prefs(db, user)
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(p, k, v)
    record_audit(db, action="NOTIFICATION_PREFS_UPDATED", resource_type="USER", actor=user, request=request, after=data)
    db.commit()
    return NotificationPrefsOut.model_validate(p)


# ----------------------------------------------------------------- avatar
@router.post("/me/avatar", response_model=UserOut)
async def upload_avatar(request: Request, file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if file.content_type not in settings.allowed_image_types:
        raise AppError("Only JPEG, PNG or WebP images are allowed.", code="invalid_file_type", status_code=415)
    max_bytes = int(settings_service.get(db, "limits.max_upload_mb")) * 1024 * 1024
    data = await file.read()
    if len(data) > max_bytes:
        raise AppError(f"Image must be smaller than {max_bytes // (1024*1024)} MB.", code="file_too_large", status_code=413)
    # magic-byte sniff
    if not (data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n" or data[:4] == b"RIFF"):
        raise AppError("File content is not a valid image.", code="invalid_file_content", status_code=415)
    ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}[file.content_type]
    name = f"avatar_{user.public_id.lower()}_{uuid.uuid4().hex[:10]}{ext}"
    dest = Path(settings.UPLOAD_DIR) / name
    dest.write_bytes(data)
    if user.avatar_url:
        old = Path(settings.UPLOAD_DIR) / Path(user.avatar_url).name
        if old.exists() and old.resolve().parent == Path(settings.UPLOAD_DIR).resolve():
            old.unlink(missing_ok=True)
    user.avatar_url = f"/static/uploads/{name}"
    record_audit(db, action="AVATAR_UPDATED", resource_type="USER", actor=user, request=request)
    db.commit()
    publish("user.updated", user_id=user.id, payload={"avatar_url": user.avatar_url})
    return UserOut.model_validate(user)


@router.delete("/me/avatar", response_model=UserOut)
def delete_avatar(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if user.avatar_url:
        old = Path(settings.UPLOAD_DIR) / Path(user.avatar_url).name
        old.unlink(missing_ok=True)
    user.avatar_url = None
    record_audit(db, action="AVATAR_REMOVED", resource_type="USER", actor=user, request=request)
    db.commit()
    publish("user.updated", user_id=user.id, payload={"avatar_url": None})
    return UserOut.model_validate(user)


# --------------------------------------------------------------- security
@router.post("/me/verify-credentials", response_model=Message)
def verify_credentials(body: VerifyCredentialsReq, user: User = Depends(get_current_user)):
    if body.email and body.email.lower() != user.email.lower():
        raise AppError("Check your e-mail and password, then try again.", code="invalid_credentials", status_code=400)
    if not verify_password(body.password, user.hashed_password):
        raise AppError("Check your e-mail and password, then try again.", code="invalid_credentials", status_code=400)
    return Message(message="Credentials verified.")


@router.post("/me/change-password", response_model=Message)
def change_password(body: ChangePasswordReq, request: Request, response: Response, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not verify_password(body.current_password, user.hashed_password):
        raise AppError("Current password is incorrect.", code="invalid_password", status_code=400)
    user.hashed_password = get_password_hash(body.new_password)
    user.password_changed_at = utcnow()
    user.must_change_password = False
    revoked = auth_service.revoke_all_sessions(db, user.id, "password_changed", except_session_id=request.state.session_id) if body.logout_other_sessions else 0
    email_service.send_password_changed(user.email, user.full_name, getattr(request.state, "client_ip", None))
    notify(db, user, title="Password changed", message=f"Your password was changed{f' and {revoked} other session(s) were signed out' if revoked else ''}.",
           category=NotificationCategory.SECURITY, priority=NotificationPriority.HIGH, respect_inapp_pref=False)
    record_audit(db, action="PASSWORD_CHANGED", resource_type="USER", actor=user, request=request, metadata={"sessions_revoked": revoked})
    db.commit()
    publish("user.updated", user_id=user.id, payload={"password_changed": True})
    return Message(message="Password updated.")


@router.post("/me/change-email", response_model=Message)
def change_email(body: ChangeEmailReq, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not verify_password(body.current_password, user.hashed_password):
        raise AppError("Current password is incorrect.", code="invalid_password", status_code=400)
    new_email = body.new_email.lower()
    if new_email == user.email.lower():
        raise AppError("That is already your e-mail address.", code="same_email", status_code=400)
    if db.query(User.id).filter(User.email == new_email).first():
        raise ConflictError("That e-mail is already in use.", code="email_taken")
    db.query(EmailToken).filter(EmailToken.user_id == user.id, EmailToken.purpose == EmailTokenPurpose.EMAIL_CHANGE, EmailToken.used_at.is_(None)).update({"used_at": utcnow()})
    raw = generate_opaque_token(32)
    db.add(EmailToken(user_id=user.id, token_hash=hash_token(raw), purpose=EmailTokenPurpose.EMAIL_CHANGE, payload=new_email,
                      expires_at=utcnow() + timedelta(hours=settings.EMAIL_VERIFY_TOKEN_HOURS), requested_ip=getattr(request.state, "client_ip", None)))
    res = email_service.send_email_change(new_email, user.full_name, raw)
    notify(db, user, title="E-mail change requested", message=f"A confirmation link was sent to {new_email}. Your login e-mail changes only after you confirm.",
           category=NotificationCategory.SECURITY, respect_inapp_pref=False)
    record_audit(db, action="EMAIL_CHANGE_REQUESTED", resource_type="USER", actor=user, request=request, metadata={"new_email": new_email, "delivery": res.delivery})
    db.commit()
    return Message(message=f"Confirmation link sent to {new_email}." + (" (Check the dev outbox.)" if res.delivery == "outbox" else ""))


# -------------------------------------------------------------------- MFA
@router.post("/me/mfa/setup", response_model=MfaSetupOut)
def mfa_setup(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if user.mfa_enabled:
        raise AppError("MFA is already enabled.", code="mfa_enabled", status_code=400)
    secret = generate_totp_secret()
    user.totp_secret_enc = encrypt_sensitive_data(secret)
    db.commit()
    uri = totp_provisioning_uri(secret, user.email)
    import io

    import qrcode
    import qrcode.image.svg

    img = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=1)
    buf = io.BytesIO()
    img.save(buf)
    return MfaSetupOut(secret=secret, otpauth_uri=uri, qr_svg=buf.getvalue().decode())


@router.post("/me/mfa/enable", response_model=MfaEnableOut)
def mfa_enable(body: MfaVerifyReq, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not user.totp_secret_enc:
        raise AppError("Run MFA setup first.", code="mfa_not_setup", status_code=400)
    if not verify_totp(decrypt_sensitive_data(user.totp_secret_enc), body.code):
        raise AppError("Invalid code. Check your authenticator app and try again.", code="mfa_invalid", status_code=400)
    codes = generate_backup_codes()
    user.backup_codes_hash = json.dumps([hash_token(c) for c in codes])
    user.mfa_enabled = True
    notify(db, user, title="Two-factor authentication enabled", message="Your account is now protected with an authenticator app.",
           category=NotificationCategory.SECURITY, respect_inapp_pref=False)
    record_audit(db, action="MFA_ENABLED", resource_type="USER", actor=user, request=request)
    db.commit()
    publish("user.updated", user_id=user.id, payload={"mfa_enabled": True})
    return MfaEnableOut(enabled=True, backup_codes=codes)


@router.post("/me/mfa/disable", response_model=Message)
def mfa_disable(body: MfaDisableReq, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not verify_password(body.current_password, user.hashed_password):
        raise AppError("Current password is incorrect.", code="invalid_password", status_code=400)
    if user.mfa_enabled and not verify_totp(decrypt_sensitive_data(user.totp_secret_enc or ""), body.code or ""):
        raise AppError("Valid MFA code required to disable.", code="mfa_invalid", status_code=400)
    if user.is_admin and bool(settings_service.get(db, "auth.admin_mfa_required")):
        raise ForbiddenError("Administrators cannot disable MFA while it is enforced.", code="mfa_enforced")
    user.mfa_enabled = False
    user.totp_secret_enc = None
    user.backup_codes_hash = None
    record_audit(db, action="MFA_DISABLED", resource_type="USER", actor=user, request=request)
    db.commit()
    publish("user.updated", user_id=user.id, payload={"mfa_enabled": False})
    return Message(message="Two-factor authentication disabled.")


# ----------------------------------------------------------- deactivate
@router.post("/me/deactivate", response_model=Message)
def deactivate(request: Request, response: Response, body: VerifyCredentialsReq, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not verify_password(body.password, user.hashed_password):
        raise AppError("Password is incorrect.", code="invalid_password", status_code=400)
    user.account_status = AccountStatus.DEACTIVATED
    user.status_reason = "Deactivated by user"
    auth_service.revoke_all_sessions(db, user.id, "deactivated")
    record_audit(db, action="ACCOUNT_DEACTIVATED", resource_type="USER", actor=user, request=request)
    db.commit()
    publish("user.status_changed", user_id=user.id, payload={"account_status": "DEACTIVATED"})
    return Message(message="Account deactivated. Sign in again any time to reactivate.")


@router.delete("/me", response_model=Message)
def delete_account(body: DeleteAccountReq, request: Request, response: Response, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not verify_password(body.current_password, user.hashed_password):
        raise AppError("Password is incorrect.", code="invalid_password", status_code=400)
    if user.is_super_admin:
        raise ForbiddenError("The super-administrator account cannot be deleted.", code="protected_account")
    # soft delete: anonymise PII, keep audit trail integrity
    pid = user.public_id
    user.deleted_at = utcnow()
    user.account_status = AccountStatus.DELETED
    user.email = f"deleted+{user.id}+{secrets.token_hex(4)}@paypulse.invalid"
    user.full_name = "Deleted User"
    user.contact_no = None
    user.address = None
    user.avatar_url = None
    user.hashed_password = get_password_hash(secrets.token_urlsafe(24))
    user.totp_secret_enc = None
    user.mfa_enabled = False
    auth_service.revoke_all_sessions(db, user.id, "account_deleted")
    for pm in db.query(PaymentMethod).filter(PaymentMethod.user_id == user.id).all():
        db.delete(pm)  # cascades to detail rows; subscriptions' FK set NULL
    db.query(Subscription).filter(Subscription.user_id == user.id).update({"deleted_at": utcnow()})
    db.query(Notification).filter(Notification.user_id == user.id).delete()
    record_audit(db, action="ACCOUNT_DELETED", resource_type="USER", actor=user, resource_id=pid, request=request, metadata={"reason": body.reason})
    db.commit()
    publish("user.deleted", payload={"user_id": pid}, admin_only=True)
    return Message(message="Your account has been deleted.")
