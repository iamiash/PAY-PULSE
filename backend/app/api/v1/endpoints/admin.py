
"""Admin API — full access to all user data, every action audited, realtime-published."""
from __future__ import annotations

import os
import shutil
import time
from datetime import date, datetime, timedelta
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import func, or_, text
from sqlalchemy.orm import Session, joinedload

from app.api.deps import page_params, require_admin, require_super_admin
from app.core.config import settings
from app.core.events import force_logout, manager, publish
from app.core.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError
from app.core.security import generate_public_id, get_password_hash, mask_email, utcnow
from app.db.database import get_db
from app.db.models import (
    AuditLog,
    Broadcast,
    BroadcastReceipt,
    Budget,
    Category,
    Notification,
    PaymentMethod,
    RefreshSession,
    SecurityEvent,
    Subscription,
    User,
)
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.platform import BroadcastAudience
from app.db.models.subscription import SubscriptionStatus
from app.db.models.user import AccountStatus, UserRole
from app.db.schemas import (
    AdminAnalytics,
    AdminBulkUserActionReq,
    AdminDashboardCharts,
    AdminDashboardMetrics,
    AdminRoleChangeReq,
    AdminSetPasswordReq,
    AdminSubscriptionRow,
    AdminSubscriptionUpdate,
    AdminUserActionReq,
    AdminUserCreate,
    AdminUserDetail,
    AdminUserRow,
    AdminUserUpdate,
    AdminWalletRow,
    AuditLogOut,
    BroadcastCreate,
    BroadcastOut,
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    Message,
    NotificationOut,
    NotifyUserRequest,
    Page,
    PageParams,
    ResolveSecurityReq,
    SecurityEventOut,
    SecurityMetrics,
    SubscriptionDetailOut,
    SystemHealth,
    SystemSettingOut,
    SystemSettingsUpdate,
    UserOut,
    WalletOverview,
)
from app.services import analytics_service, auth_service, settings_service
from app.services import subscription_service as subsvc
from app.services.audit_service import record_audit, snapshot
from app.services.email_service import email_service
from app.services.notification_service import notify

router = APIRouter(dependencies=[Depends(require_admin)])
_START = time.time()
def _fresh(actor: User) -> None:
    if actor.must_change_password:
        raise ForbiddenError("Change your password before performing destructive actions.", code="password_change_required")


_USER_AUDIT = ("full_name", "email", "contact_no", "address", "country", "dob", "email_verified", "role", "account_status", "status_reason")


def _user_or_404(db: Session, user_id: int) -> User:
    u = db.query(User).options(joinedload(User.preference)).filter(User.id == user_id).first()
    if not u:
        raise NotFoundError("User not found.")
    return u


def _guard_target(actor: User, target: User) -> None:
    """Admins may not act on super-admins; nobody acts on themselves via admin actions."""
    if target.id == actor.id:
        raise ForbiddenError("Use your own profile settings for your account.", code="self_action")
    if target.role == UserRole.SUPER_ADMIN and actor.role != UserRole.SUPER_ADMIN:
        raise ForbiddenError("Only a super-admin can manage another super-admin.", code="insufficient_role")


def _user_row(db: Session, u: User, stats: Dict[int, Dict]) -> AdminUserRow:
    st = stats.get(u.id, {})
    row = AdminUserRow.model_validate(u)
    row.subscriptions_count = st.get("subs", 0)
    row.monthly_spend = round(st.get("monthly", 0.0), 2)
    row.payment_methods_count = st.get("pms", 0)
    row.active_sessions = st.get("sessions", 0)
    row.is_locked = u.is_locked
    return row


def _user_stats(db: Session, ids: List[int]) -> Dict[int, Dict]:
    if not ids:
        return {}
    out: Dict[int, Dict] = {i: {} for i in ids}
    for uid, n in db.query(Subscription.user_id, func.count(Subscription.id)).filter(Subscription.user_id.in_(ids), Subscription.deleted_at.is_(None)).group_by(Subscription.user_id).all():
        out[uid]["subs"] = n
    for uid, n in db.query(PaymentMethod.user_id, func.count(PaymentMethod.id)).filter(PaymentMethod.user_id.in_(ids), PaymentMethod.deleted_at.is_(None)).group_by(PaymentMethod.user_id).all():
        out[uid]["pms"] = n
    now = utcnow()
    for uid, n in db.query(RefreshSession.user_id, func.count(RefreshSession.id)).filter(RefreshSession.user_id.in_(ids), RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now).group_by(RefreshSession.user_id).all():
        out[uid]["sessions"] = n
    for s in db.query(Subscription).filter(Subscription.user_id.in_(ids), Subscription.deleted_at.is_(None), Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL])).all():
        out[s.user_id]["monthly"] = out[s.user_id].get("monthly", 0.0) + subsvc.to_user_currency(db, subsvc.monthly_cost_of(s), s.currency, "BDT")
    return out


# ================================================================ DASHBOARD
@router.get("/dashboard/metrics", response_model=AdminDashboardMetrics)
@router.get("/dashboard", response_model=AdminDashboardMetrics, include_in_schema=False)
@router.get("/stats", response_model=AdminDashboardMetrics, include_in_schema=False)
def dashboard_metrics(db: Session = Depends(get_db)):
    return analytics_service.platform_metrics(db)


@router.get("/dashboard/charts", response_model=AdminDashboardCharts)
def dashboard_charts(months: int = Query(12, ge=3, le=24), db: Session = Depends(get_db)):
    return analytics_service.platform_charts(db, months)


@router.get("/dashboard/activity")
def dashboard_activity(limit: int = Query(20, le=100), db: Session = Depends(get_db)):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [_audit_out(a) for a in logs]


@router.get("/analytics", response_model=AdminAnalytics)
def platform_analytics(period: str = "last_12_months", db: Session = Depends(get_db)):
    return analytics_service.platform_analytics(db, period)


# ==================================================================== USERS
@router.get("/users", response_model=Page[AdminUserRow])
def list_users(p: PageParams = Depends(page_params), role: str | None = None, account_status: str | None = Query(None, alias="status"), verified: bool | None = None,
               mfa: bool | None = None, locked: bool | None = None, country: str | None = None, include_deleted: bool = False, db: Session = Depends(get_db)):
    q = db.query(User).options(joinedload(User.preference))
    if not include_deleted:
        q = q.filter(User.deleted_at.is_(None))
    if role and role != "all":
        q = q.filter(User.role == UserRole(role))
    if account_status and account_status != "all":
        q = q.filter(User.account_status == AccountStatus(account_status))
    if verified is not None:
        q = q.filter(User.email_verified.is_(verified))
    if mfa is not None:
        q = q.filter(User.mfa_enabled.is_(mfa))
    if locked:
        q = q.filter(User.locked_until > utcnow())
    if country:
        q = q.filter(User.country == country)
    if p.q:
        like = f"%{p.q}%"
        q = q.filter(or_(User.full_name.ilike(like), User.email.ilike(like), User.public_id.ilike(like), User.contact_no.ilike(like)))
    total = q.count()
    sort_map = {"created_at": User.created_at, "full_name": User.full_name, "email": User.email, "last_login_at": User.last_login_at, "last_seen_at": User.last_seen_at, "role": User.role}
    if p.sort:
        col = sort_map.get(p.sort.lstrip("-"), User.created_at)
        q = q.order_by(col.desc() if p.sort.startswith("-") else col.asc())
    else:
        q = q.order_by(User.created_at.desc())
    users = q.offset(p.offset).limit(p.page_size).all()
    stats = _user_stats(db, [u.id for u in users])
    return Page[AdminUserRow].build([_user_row(db, u, stats) for u in users], total, p.page, p.page_size)


@router.get("/users/export.csv")
def export_users(db: Session = Depends(get_db), actor: User = Depends(require_admin), request: Request = None):
    import csv
    import io
    users = db.query(User).filter(User.deleted_at.is_(None)).order_by(User.created_at).all()
    stats = _user_stats(db, [u.id for u in users])
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["user_id", "full_name", "email", "role", "status", "verified", "mfa", "country", "subscriptions", "monthly_spend_bdt", "payment_methods", "created_at", "last_login_at"])
    for u in users:
        st = stats.get(u.id, {})
        w.writerow([u.public_id, u.full_name, u.email, u.role.value, u.account_status.value, u.email_verified, u.mfa_enabled, u.country or "", st.get("subs", 0), round(st.get("monthly", 0), 2), st.get("pms", 0), u.created_at.isoformat(), u.last_login_at.isoformat() if u.last_login_at else ""])
    record_audit(db, action="ADMIN_USERS_EXPORTED", resource_type="USER", actor=actor, request=request, metadata={"count": len(users)})
    db.commit()
    return Response(("\ufeff" + out.getvalue()).encode(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="paypulse-users.csv"'})


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(body: AdminUserCreate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    if body.role == "SUPER_ADMIN" and actor.role != UserRole.SUPER_ADMIN:
        raise ForbiddenError("Only a super-admin can create super-admins.", code="insufficient_role")
    email = body.email.lower()
    if db.query(User.id).filter(User.email == email).first():
        raise ConflictError("An account with this e-mail already exists.", code="email_taken")
    prefix = "ADM" if body.role != "USER" else "PP"
    public_id = generate_public_id(prefix)
    while db.query(User.id).filter(User.public_id == public_id).first():
        public_id = generate_public_id(prefix)
    u = User(public_id=public_id, full_name=body.full_name.strip(), email=email, hashed_password=get_password_hash(body.password), role=UserRole(body.role),
             account_status=AccountStatus.ACTIVE, email_verified=True, email_verified_at=utcnow(), must_change_password=body.must_change_password,
             password_changed_at=utcnow(), country=settings.DEFAULT_COUNTRY)
    db.add(u)
    db.flush()
    auth_service.ensure_preferences(db, u)
    record_audit(db, action="ADMIN_USER_CREATED", resource_type="USER", actor=actor, resource_id=u.id, request=request, after={"public_id": public_id, "role": body.role, "email": email})
    if body.send_welcome_email:
        email_service.send_admin_temp_password(u.email, u.full_name, u.public_id, body.password)
    db.commit()
    publish("admin.user.changed", payload={"id": u.id, "op": "created"}, admin_only=True)
    return UserOut.model_validate(_user_or_404(db, u.id))


@router.get("/users/{user_id}", response_model=AdminUserDetail)
def get_user(user_id: int, db: Session = Depends(get_db)):
    u = _user_or_404(db, user_id)
    st = _user_stats(db, [u.id]).get(u.id, {})
    live = [s for s in subsvc.base_query(db, u.id).all() if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL)]
    cur = u.preference.currency if u.preference else "BDT"
    monthly_user_cur = sum(subsvc.to_user_currency(db, subsvc.monthly_cost_of(s), s.currency, cur) for s in live)
    sec = db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.user_id == u.id).scalar() or 0
    unresolved = db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.user_id == u.id, SecurityEvent.resolved.is_(False)).scalar() or 0
    notif_unread = db.query(func.count(Notification.id)).filter(Notification.user_id == u.id, Notification.is_read.is_(False)).scalar() or 0
    last_audit = db.query(AuditLog).filter(or_(AuditLog.actor_user_id == u.id, AuditLog.target_user_id == u.id)).order_by(AuditLog.created_at.desc()).first()
    return AdminUserDetail(user=UserOut.model_validate(u), stats={
        "subscriptions_total": st.get("subs", 0), "subscriptions_active": len(live), "monthly_spend": round(monthly_user_cur, 2), "yearly_spend": round(monthly_user_cur * 12, 2), "currency": cur,
        "monthly_spend_bdt": round(st.get("monthly", 0.0), 2), "payment_methods": st.get("pms", 0), "active_sessions": st.get("sessions", 0),
        "security_events": sec, "security_unresolved": unresolved, "unread_notifications": notif_unread, "is_locked": u.is_locked, "locked_until": u.locked_until,
        "failed_login_attempts": u.failed_login_attempts, "password_changed_at": u.password_changed_at, "email_verified_at": u.email_verified_at,
        "account_age_days": (utcnow() - u.created_at).days, "last_activity": last_audit.created_at if last_audit else None, "deleted_at": u.deleted_at,
        "category_breakdown": subsvc.category_breakdown(db, live, cur),
    },
        subscriptions=[subsvc.serialize(db, s, detail=False).model_dump(mode="json") for s in subsvc.base_query(db, u.id).order_by(Subscription.next_billing_date).all()],
        payment_methods=_wallet_rows(db, u),
        sessions=[{"session_id": s.session_id, "device": s.device_label, "ip": s.ip_address, "created_at": s.created_at, "last_used_at": s.last_used_at, "expires_at": s.expires_at, "is_admin_session": s.is_admin_session} for s in auth_service.active_sessions(db, u.id)],
        recent_notifications=[NotificationOut.model_validate(n).model_dump(mode="json") for n in db.query(Notification).filter(Notification.user_id == u.id).order_by(Notification.created_at.desc()).limit(15).all()],
        recent_audit=[_audit_out(a).model_dump(mode="json") for a in db.query(AuditLog).filter(or_(AuditLog.actor_user_id == u.id, AuditLog.target_user_id == u.id)).order_by(AuditLog.created_at.desc()).limit(25).all()],
        security_events=[_sec_out(e).model_dump(mode="json") for e in db.query(SecurityEvent).filter(SecurityEvent.user_id == u.id).order_by(SecurityEvent.created_at.desc()).limit(25).all()],
        budgets=[_budget_out(db, u, b) for b in db.query(Budget).filter(Budget.user_id == u.id).all()],
    )


def _wallet_rows(db: Session, u: User) -> List[Dict[str, Any]]:
    from app.api.v1.endpoints.wallet import overview
    ov = overview(db, u)
    return [x.model_dump(mode="json") for x in (ov.banks + ov.cards + ov.mobile)]


def _budget_out(db: Session, u: User, b: Budget) -> Dict[str, Any]:
    from app.api.v1.endpoints.budgets import compute
    return compute(db, u, b).model_dump(mode="json")


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: AdminUserUpdate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    u = _user_or_404(db, user_id)
    if u.id != actor.id:
        _guard_target(actor, u)
    data = body.model_dump(exclude_unset=True)
    before = snapshot(u, _USER_AUDIT)
    if "email" in data and data["email"]:
        new = data["email"].lower()
        if new != u.email and db.query(User.id).filter(User.email == new).first():
            raise ConflictError("E-mail already in use.", code="email_taken")
        data["email"] = new
    for k, v in data.items():
        setattr(u, k, v)
    if data.get("email_verified") and not u.email_verified_at:
        u.email_verified_at = utcnow()
        if u.account_status == AccountStatus.PENDING_VERIFICATION:
            u.account_status = AccountStatus.ACTIVE
    record_audit(db, action="ADMIN_USER_UPDATED", resource_type="USER", actor=actor, resource_id=u.id, request=request, before=before, after=snapshot(u, _USER_AUDIT))
    db.commit()
    publish("admin.user.changed", payload={"id": u.id, "op": "updated"}, admin_only=True)
    publish("profile.updated", user_id=u.id, payload={"by": "admin"})
    return UserOut.model_validate(_user_or_404(db, u.id))


def _apply_action(db: Session, actor: User, u: User, action: str, reason: str | None, request: Request, notify_user: bool = True) -> str:
    _guard_target(actor, u)
    before = {"status": u.account_status.value}
    msg = ""
    if action == "SUSPEND":
        u.account_status, u.status_reason = AccountStatus.SUSPENDED, reason
        auth_service.revoke_all_sessions(db, u.id, "account_suspended")
        force_logout(u.id, "account_suspended")
        msg = "Account suspended."
    elif action == "UNSUSPEND" or action == "REACTIVATE" or action == "UNBAN":
        u.account_status = AccountStatus.ACTIVE if u.email_verified else AccountStatus.PENDING_VERIFICATION
        u.status_reason = None
        msg = "Account reactivated."
    elif action == "BAN":
        u.account_status, u.status_reason = AccountStatus.BANNED, reason
        auth_service.revoke_all_sessions(db, u.id, "account_banned")
        force_logout(u.id, "account_banned")
        msg = "Account banned."
    elif action == "DEACTIVATE":
        u.account_status, u.status_reason = AccountStatus.DEACTIVATED, reason
        auth_service.revoke_all_sessions(db, u.id, "account_deactivated")
        force_logout(u.id, "account_deactivated")
        msg = "Account deactivated."
    elif action == "FORCE_LOGOUT":
        n = auth_service.revoke_all_sessions(db, u.id, "admin_force_logout")
        force_logout(u.id, "admin_force_logout")
        msg = f"{n} session(s) revoked."
    elif action == "FORCE_PASSWORD_RESET":
        u.must_change_password = True
        auth_service.revoke_all_sessions(db, u.id, "password_reset_required")
        force_logout(u.id, "password_reset_required")
        msg = "User must change password at next login."
    elif action == "VERIFY_EMAIL":
        u.email_verified, u.email_verified_at = True, utcnow()
        if u.account_status == AccountStatus.PENDING_VERIFICATION:
            u.account_status = AccountStatus.ACTIVE
        msg = "E-mail marked verified."
    elif action == "UNLOCK":
        u.locked_until, u.failed_login_attempts = None, 0
        msg = "Account unlocked."
    elif action == "RESET_MFA":
        u.mfa_enabled, u.totp_secret_enc, u.backup_codes_hash = False, None, None
        msg = "MFA reset."
    elif action == "SOFT_DELETE":
        u.deleted_at, u.account_status, u.status_reason = utcnow(), AccountStatus.DELETED, reason
        auth_service.revoke_all_sessions(db, u.id, "account_deleted")
        force_logout(u.id, "account_deleted")
        msg = "Account moved to trash."
    elif action == "RESTORE":
        u.deleted_at, u.account_status, u.status_reason = None, (AccountStatus.ACTIVE if u.email_verified else AccountStatus.PENDING_VERIFICATION), None
        msg = "Account restored."
    else:
        raise AppError("Unknown action.", code="invalid_action")
    record_audit(db, action=f"ADMIN_USER_{action}", resource_type="USER", actor=actor, resource_id=u.id, request=request, before=before, after={"status": u.account_status.value, "reason": reason})
    if notify_user and action in ("SUSPEND", "UNSUSPEND", "REACTIVATE", "UNBAN", "BAN", "DEACTIVATE", "RESTORE", "FORCE_PASSWORD_RESET", "UNLOCK", "RESET_MFA", "VERIFY_EMAIL"):
        notify(db, u, title=f"Account update: {msg.rstrip('.')}", message=(reason or "Your account status was updated by an administrator."), category=NotificationCategory.SECURITY,
               priority=NotificationPriority.HIGH, respect_inapp_pref=False)
        if action in ("SUSPEND", "BAN", "DEACTIVATE", "UNSUSPEND", "UNBAN", "REACTIVATE", "RESTORE"):
            email_service.send_account_status(u.email, u.full_name, u.account_status.value, reason)
    return msg


@router.post("/users/{user_id}/action", response_model=Message)
@router.post("/users/{user_id}/actions", response_model=Message, include_in_schema=False)
def user_action(user_id: int, body: AdminUserActionReq, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    u = _user_or_404(db, user_id)
    if body.action in ("BAN", "SOFT_DELETE"):
        _fresh(actor)
    msg = _apply_action(db, actor, u, body.action, body.reason, request, body.notify_user)
    db.commit()
    publish("admin.user.changed", payload={"id": u.id, "op": body.action.lower()}, admin_only=True)
    publish("account.status", user_id=u.id, payload={"status": u.account_status.value})
    return Message(message=msg)


@router.post("/users/bulk", response_model=Message)
def bulk_user_action(body: AdminBulkUserActionReq, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    users = db.query(User).filter(User.id.in_(body.user_ids)).all()
    done, skipped = 0, []
    for u in users:
        try:
            _apply_action(db, actor, u, body.action, body.reason, request)
            done += 1
        except ForbiddenError:
            skipped.append(u.public_id)
    db.commit()
    publish("admin.user.changed", payload={"op": "bulk", "action": body.action, "count": done}, admin_only=True)
    return Message(message=f"{body.action.replace('_', ' ').title()} applied to {done} user(s)." + (f" Skipped: {', '.join(skipped)}." if skipped else ""))


@router.post("/users/{user_id}/role", response_model=UserOut, dependencies=[Depends(require_super_admin)])
def change_role(user_id: int, body: AdminRoleChangeReq, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    u = _user_or_404(db, user_id)
    if u.id == actor.id:
        raise ForbiddenError("You cannot change your own role.", code="self_action")
    if u.role == UserRole.SUPER_ADMIN and body.role != "SUPER_ADMIN":
        if db.query(func.count(User.id)).filter(User.role == UserRole.SUPER_ADMIN, User.deleted_at.is_(None)).scalar() <= 1:
            raise ConflictError("At least one super-admin must remain.", code="last_super_admin")
    before = u.role.value
    u.role = UserRole(body.role)
    if body.role != "USER" and not u.public_id.startswith("ADM"):
        pass  # keep identifier stable; role governs access
    auth_service.revoke_all_sessions(db, u.id, "role_changed")
    force_logout(u.id, "role_changed")
    record_audit(db, action="ADMIN_ROLE_CHANGED", resource_type="USER", actor=actor, resource_id=u.id, request=request, before={"role": before}, after={"role": body.role, "reason": body.reason})
    notify(db, u, title="Your role was updated", message=f"Your account role is now {body.role.replace('_', ' ').title()}. Please sign in again.", category=NotificationCategory.SECURITY, priority=NotificationPriority.HIGH, respect_inapp_pref=False)
    db.commit()
    publish("admin.user.changed", payload={"id": u.id, "op": "role"}, admin_only=True)
    return UserOut.model_validate(_user_or_404(db, u.id))


@router.post("/users/{user_id}/set-password", response_model=Message)
def set_password(user_id: int, body: AdminSetPasswordReq, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    u = _user_or_404(db, user_id)
    _guard_target(actor, u)
    _fresh(actor)
    u.hashed_password = get_password_hash(body.new_password)
    u.password_changed_at = utcnow()
    u.must_change_password = body.must_change_password
    u.failed_login_attempts, u.locked_until = 0, None
    if body.logout_all_sessions:
        auth_service.revoke_all_sessions(db, u.id, "admin_password_set")
        force_logout(u.id, "admin_password_set")
    record_audit(db, action="ADMIN_PASSWORD_SET", resource_type="USER", actor=actor, resource_id=u.id, request=request)
    email_service.send_admin_temp_password(u.email, u.full_name, u.public_id, body.new_password)
    db.commit()
    return Message(message="Temporary password set and e-mailed to the user.")


@router.get("/users/{user_id}/sessions")
def user_sessions(user_id: int, db: Session = Depends(get_db)):
    _user_or_404(db, user_id)
    return [{"session_id": s.session_id, "device": s.device_label, "ip": s.ip_address, "user_agent": s.user_agent, "created_at": s.created_at, "last_used_at": s.last_used_at,
             "expires_at": s.expires_at, "is_admin_session": s.is_admin_session} for s in auth_service.active_sessions(db, user_id)]


@router.delete("/users/{user_id}/sessions/{session_id}", response_model=Message)
def revoke_user_session(user_id: int, session_id: str, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    s = db.query(RefreshSession).filter(RefreshSession.user_id == user_id, RefreshSession.session_id == session_id).first()
    if not s:
        raise NotFoundError("Session not found.")
    auth_service.revoke_session(db, s, "admin_revoked")
    record_audit(db, action="ADMIN_SESSION_REVOKED", resource_type="SESSION", actor=actor, resource_id=session_id, request=request, metadata={"user_id": user_id})
    db.commit()
    force_logout(user_id, "session_revoked")
    return Message(message="Session revoked.")


# ---- per-user drill-down (admin has full access to everything a user has)
@router.get("/users/{user_id}/subscriptions", response_model=List[SubscriptionDetailOut])
def user_subscriptions(user_id: int, include_deleted: bool = False, db: Session = Depends(get_db)):
    _user_or_404(db, user_id)
    q = db.query(Subscription).filter(Subscription.user_id == user_id)
    if not include_deleted:
        q = q.filter(Subscription.deleted_at.is_(None))
    return [subsvc.serialize(db, s, detail=True) for s in q.order_by(Subscription.next_billing_date).all()]


@router.get("/users/{user_id}/wallet", response_model=WalletOverview)
def user_wallet(user_id: int, db: Session = Depends(get_db)):
    from app.api.v1.endpoints.wallet import overview
    return overview(db, _user_or_404(db, user_id))


@router.get("/users/{user_id}/notifications", response_model=List[NotificationOut])
def user_notifications(user_id: int, limit: int = Query(50, le=200), db: Session = Depends(get_db)):
    _user_or_404(db, user_id)
    return [NotificationOut.model_validate(n) for n in db.query(Notification).filter(Notification.user_id == user_id).order_by(Notification.created_at.desc()).limit(limit).all()]


@router.get("/users/{user_id}/analytics")
def user_analytics(user_id: int, period: str = "this_month", db: Session = Depends(get_db)):
    return analytics_service.user_analytics(db, _user_or_404(db, user_id), period)


@router.get("/users/{user_id}/audit", response_model=List[AuditLogOut])
def user_audit(user_id: int, limit: int = Query(50, le=200), db: Session = Depends(get_db)):
    rows = db.query(AuditLog).filter(or_(AuditLog.actor_user_id == user_id, AuditLog.target_user_id == user_id)).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [_audit_out(a) for a in rows]


@router.get("/users/{user_id}/security", response_model=List[SecurityEventOut])
def user_security(user_id: int, limit: int = Query(50, le=200), db: Session = Depends(get_db)):
    return [_sec_out(e) for e in db.query(SecurityEvent).filter(SecurityEvent.user_id == user_id).order_by(SecurityEvent.created_at.desc()).limit(limit).all()]


@router.post("/users/{user_id}/notify", response_model=Message)
def notify_user(
    user_id: int,
    body: NotifyUserRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_admin),
):
    """Send a direct notification to one user.

    FIX: this used to take a raw ``Dict[str, Any]`` and call
    ``NotificationPriority(body.get("priority", "NORMAL"))``. The enum members are
    lowercase, so the *default* path raised ``ValueError`` and returned HTTP 500.
    The request is now validated by ``NotifyUserRequest``, which also normalises
    any casing for backwards compatibility.
    """
    u = _user_or_404(db, user_id)
    notify(
        db, u, title=body.title, message=body.message, category=NotificationCategory.SYSTEM,
        priority=NotificationPriority(body.priority), action_url=body.action_url, respect_inapp_pref=False,
    )
    if body.send_email:
        email_service.send_broadcast(u.email, u.full_name, body.title, body.message, body.action_url)
    record_audit(
        db, action="ADMIN_USER_NOTIFIED", resource_type="USER", actor=actor, resource_id=u.id, request=request,
        metadata={"title": body.title, "priority": body.priority, "email_sent": body.send_email},
    )
    db.commit()
    publish("notification.created", user_id=u.id, payload={"title": body.title, "priority": body.priority})
    publish("admin.user.notified", payload={"id": u.id, "title": body.title}, admin_only=True)
    return Message(message="Notification sent.")


# ============================================================ SUBSCRIPTIONS
def _sub_row(db: Session, s: Subscription) -> AdminSubscriptionRow:
    return AdminSubscriptionRow(id=s.id, name=s.name, provider=s.provider, category=s.category.name, category_color=s.category.color_hex, status=s.status.value, cost=float(s.cost), currency=s.currency,
                                monthly_cost=round(subsvc.monthly_cost_of(s), 2), billing_cycle=s.billing_cycle.value, next_billing_date=s.next_billing_date, is_trial=s.is_trial, auto_renewal=s.auto_renewal,
                                payment_kind=s.payment_method.kind.value if s.payment_method else None, payment_masked=s.payment_method.masked_identifier if s.payment_method else None, created_at=s.created_at,
                                owner_id=s.user.id, owner_user_id=s.user.public_id, owner_name=s.user.full_name, owner_email_masked=mask_email(s.user.email))


@router.get("/subscriptions", response_model=Page[AdminSubscriptionRow])
def all_subscriptions(p: PageParams = Depends(page_params), status_filter: str | None = Query(None, alias="status"), category_id: int | None = None, user_id: int | None = None,
                      billing_cycle: str | None = None, include_deleted: bool = False, db: Session = Depends(get_db)):
    q = db.query(Subscription).options(joinedload(Subscription.user), joinedload(Subscription.category), joinedload(Subscription.payment_method)).join(User, Subscription.user_id == User.id)
    if not include_deleted:
        q = q.filter(Subscription.deleted_at.is_(None))
    if status_filter and status_filter != "all":
        q = q.filter(Subscription.status == SubscriptionStatus(status_filter))
    if category_id:
        q = q.filter(Subscription.category_id == category_id)
    if user_id:
        q = q.filter(Subscription.user_id == user_id)
    if billing_cycle:
        q = q.filter(Subscription.billing_cycle == billing_cycle)
    if p.q:
        like = f"%{p.q}%"
        q = q.filter(or_(Subscription.name.ilike(like), Subscription.provider.ilike(like), User.full_name.ilike(like), User.email.ilike(like), User.public_id.ilike(like)))
    total = q.count()
    sort_map = {"created_at": Subscription.created_at, "cost": Subscription.cost, "next_billing_date": Subscription.next_billing_date, "name": Subscription.name, "owner": User.full_name}
    col = sort_map.get((p.sort or "-created_at").lstrip("-"), Subscription.created_at)
    q = q.order_by(col.asc() if p.sort and not p.sort.startswith("-") else col.desc())
    return Page[AdminSubscriptionRow].build([_sub_row(db, s) for s in q.offset(p.offset).limit(p.page_size).all()], total, p.page, p.page_size)


@router.get("/subscriptions/{sub_id}", response_model=SubscriptionDetailOut)
def admin_get_subscription(sub_id: int, db: Session = Depends(get_db)):
    s = db.query(Subscription).filter(Subscription.id == sub_id).first()
    if not s:
        raise NotFoundError("Subscription not found.")
    return subsvc.serialize(db, s, detail=True)


@router.patch("/subscriptions/{sub_id}", response_model=SubscriptionDetailOut)
def admin_update_subscription(sub_id: int, body: AdminSubscriptionUpdate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    s = db.query(Subscription).filter(Subscription.id == sub_id).first()
    if not s:
        raise NotFoundError("Subscription not found.")
    before = snapshot(s, ("status", "category_id", "notes"))
    if body.status:
        s.status, s.status_changed_at = SubscriptionStatus(body.status), utcnow()
    if body.category_id:
        if not db.query(Category.id).filter(Category.id == body.category_id).first():
            raise AppError("Category not found.", code="invalid_category")
        s.category_id = body.category_id
    if body.notes is not None:
        s.notes = body.notes
    record_audit(db, action="ADMIN_SUBSCRIPTION_UPDATED", resource_type="SUBSCRIPTION", actor=actor, resource_id=s.id, request=request, before=before, after=snapshot(s, ("status", "category_id", "notes")), metadata={"reason": body.reason})
    notify(db, s.user, title=f"{s.name} updated by support", message=body.reason or "An administrator adjusted this subscription.", category=NotificationCategory.SYSTEM, subscription_id=s.id, respect_inapp_pref=False)
    db.commit()
    publish("subscription.updated", user_id=s.user_id, payload={"id": s.id, "by": "admin"})
    publish("admin.subscription.changed", payload={"id": s.id}, admin_only=True)
    return subsvc.serialize(db, s, detail=True)


@router.delete("/subscriptions/{sub_id}", response_model=Message)
def admin_delete_subscription(sub_id: int, request: Request, reason: str | None = None, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    s = db.query(Subscription).filter(Subscription.id == sub_id, Subscription.deleted_at.is_(None)).first()
    if not s:
        raise NotFoundError("Subscription not found.")
    s.deleted_at = utcnow()
    record_audit(db, action="ADMIN_SUBSCRIPTION_DELETED", resource_type="SUBSCRIPTION", actor=actor, resource_id=s.id, request=request, before={"name": s.name, "owner": s.user_id}, metadata={"reason": reason})
    notify(db, s.user, title=f"{s.name} removed by support", message=reason or "An administrator removed this subscription. Contact support if unexpected.", category=NotificationCategory.SYSTEM, respect_inapp_pref=False)
    db.commit()
    publish("subscription.deleted", user_id=s.user_id, payload={"id": s.id, "name": s.name})
    publish("admin.subscription.changed", payload={"id": s.id, "op": "deleted"}, admin_only=True)
    return Message(message="Subscription removed (soft delete).")


# ================================================================ CATEGORIES
@router.get("/categories", response_model=List[CategoryOut])
def admin_categories(db: Session = Depends(get_db)):
    counts = dict(db.query(Subscription.category_id, func.count(Subscription.id)).filter(Subscription.deleted_at.is_(None)).group_by(Subscription.category_id).all())
    out = []
    for c in db.query(Category).order_by(Category.sort_order, Category.name).all():
        o = CategoryOut.model_validate(c)
        o.subscriptions_count = counts.get(c.id, 0)
        out.append(o)
    return out


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(body: CategoryCreate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    slug = body.name.lower().strip().replace("&", "and").replace(" ", "-")
    if db.query(Category.id).filter(or_(Category.slug == slug, func.lower(Category.name) == body.name.lower())).first():
        raise ConflictError("A category with this name already exists.", code="duplicate_category")
    max_sort = db.query(func.max(Category.sort_order)).scalar() or 0
    c = Category(name=body.name.strip(), slug=slug, description=body.description, icon=body.icon, color_hex=body.color_hex, is_active=body.is_active, is_system=False, sort_order=body.sort_order if body.sort_order is not None else max_sort + 1)
    db.add(c)
    db.flush()
    record_audit(db, action="CATEGORY_CREATED", resource_type="CATEGORY", actor=actor, resource_id=c.id, request=request, after=body.model_dump())
    db.commit()
    publish("category.changed", payload={"id": c.id, "op": "created"})
    return CategoryOut.model_validate(c)


@router.patch("/categories/{cat_id}", response_model=CategoryOut)
def update_category(cat_id: int, body: CategoryUpdate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    c = db.query(Category).filter(Category.id == cat_id).first()
    if not c:
        raise NotFoundError("Category not found.")
    data = body.model_dump(exclude_unset=True)
    if "name" in data and data["name"] and db.query(Category.id).filter(func.lower(Category.name) == data["name"].lower(), Category.id != c.id).first():
        raise ConflictError("Another category already uses this name.", code="duplicate_category")
    before = snapshot(c, ("name", "icon", "color_hex", "is_active", "sort_order", "description"))
    for k, v in data.items():
        setattr(c, k, v)
    record_audit(db, action="CATEGORY_UPDATED", resource_type="CATEGORY", actor=actor, resource_id=c.id, request=request, before=before, after=data)
    db.commit()
    publish("category.changed", payload={"id": c.id, "op": "updated"})
    return CategoryOut.model_validate(c)


@router.post("/categories/reorder", response_model=Message)
def reorder_categories(ids: List[int], request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    for i, cid in enumerate(ids):
        db.query(Category).filter(Category.id == cid).update({"sort_order": i})
    record_audit(db, action="CATEGORY_REORDERED", resource_type="CATEGORY", actor=actor, request=request, metadata={"order": ids})
    db.commit()
    publish("category.changed", payload={"op": "reordered"})
    return Message(message="Order saved.")


@router.delete("/categories/{cat_id}", response_model=Message)
def delete_category(cat_id: int, request: Request, move_to: int | None = None, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    c = db.query(Category).filter(Category.id == cat_id).first()
    if not c:
        raise NotFoundError("Category not found.")
    if c.is_system:
        raise ForbiddenError("System categories cannot be deleted — deactivate instead.", code="system_category")
    in_use = db.query(func.count(Subscription.id)).filter(Subscription.category_id == c.id).scalar() or 0
    if in_use:
        if not move_to:
            raise ConflictError(f"{in_use} subscription(s) use this category. Provide move_to.", code="category_in_use", details={"count": in_use})
        if not db.query(Category.id).filter(Category.id == move_to, Category.id != c.id).first():
            raise AppError("Invalid target category.", code="invalid_category")
        db.query(Subscription).filter(Subscription.category_id == c.id).update({"category_id": move_to})
        db.query(Budget).filter_by(category_id=c.id).update({"category_id": move_to})
    db.delete(c)
    record_audit(db, action="CATEGORY_DELETED", resource_type="CATEGORY", actor=actor, resource_id=cat_id, request=request, before={"name": c.name}, metadata={"moved_to": move_to, "affected": in_use})
    db.commit()
    publish("category.changed", payload={"id": cat_id, "op": "deleted"})
    return Message(message="Category deleted." + (f" {in_use} subscription(s) moved." if in_use else ""))


# ==================================================================== WALLET
@router.get("/wallet", response_model=Page[AdminWalletRow])
def all_payment_methods(p: PageParams = Depends(page_params), kind: str | None = None, user_id: int | None = None, db: Session = Depends(get_db)):
    q = db.query(PaymentMethod).options(joinedload(PaymentMethod.user), joinedload(PaymentMethod.bank), joinedload(PaymentMethod.card), joinedload(PaymentMethod.mobile)).join(User).filter(PaymentMethod.deleted_at.is_(None))
    if kind and kind != "all":
        q = q.filter(PaymentMethod.kind == kind.upper())
    if user_id:
        q = q.filter(PaymentMethod.user_id == user_id)
    if p.q:
        like = f"%{p.q}%"
        q = q.filter(or_(PaymentMethod.label.ilike(like), User.full_name.ilike(like), User.email.ilike(like), User.public_id.ilike(like), PaymentMethod.last4 == p.q))
    total = q.count()
    rows = q.order_by(PaymentMethod.created_at.desc()).offset(p.offset).limit(p.page_size).all()
    counts = dict(db.query(Subscription.payment_method_id, func.count(Subscription.id)).filter(Subscription.payment_method_id.in_([r.id for r in rows] or [0]), Subscription.deleted_at.is_(None)).group_by(Subscription.payment_method_id).all())
    out = []
    for pm in rows:
        detail = pm.bank.bank_name if pm.bank else (f"{pm.card.network} {pm.card.card_category}" if pm.card else (pm.mobile.provider.title() if pm.mobile else ""))
        out.append(AdminWalletRow(id=pm.id, kind=pm.kind.value, label=pm.label, masked_identifier=pm.masked_identifier, detail=detail, is_default=pm.is_default, is_active=pm.is_active,
                                  subscriptions_count=counts.get(pm.id, 0), created_at=pm.created_at, owner_id=pm.user.id, owner_user_id=pm.user.public_id, owner_name=pm.user.full_name, owner_email_masked=mask_email(pm.user.email)))
    return Page[AdminWalletRow].build(out, total, p.page, p.page_size)


@router.get("/wallet/summary")
def wallet_summary(db: Session = Depends(get_db)):
    kinds = dict(db.query(PaymentMethod.kind, func.count(PaymentMethod.id)).filter(PaymentMethod.deleted_at.is_(None)).group_by(PaymentMethod.kind).all())
    from app.db.models import PaymentCardDetail, PaymentMobileDetail
    networks = db.query(PaymentCardDetail.network, func.count(PaymentCardDetail.id)).join(PaymentMethod).filter(PaymentMethod.deleted_at.is_(None)).group_by(PaymentCardDetail.network).all()
    providers = db.query(PaymentMobileDetail.provider, func.count(PaymentMobileDetail.id)).join(PaymentMethod).filter(PaymentMethod.deleted_at.is_(None)).group_by(PaymentMobileDetail.provider).all()
    today = date.today()
    expiring = db.query(func.count(PaymentCardDetail.id)).join(PaymentMethod).filter(PaymentMethod.deleted_at.is_(None), ((PaymentCardDetail.expiry_year == today.year) & (PaymentCardDetail.expiry_month <= today.month + 2)) | (PaymentCardDetail.expiry_year < today.year)).scalar() or 0
    return {"by_kind": [{"kind": (k.value if hasattr(k, "value") else k), "count": v} for k, v in kinds.items()], "networks": [{"label": n, "count": c} for n, c in networks],
            "providers": [{"label": p_, "count": c} for p_, c in providers], "cards_expiring_soon": expiring, "total": sum(kinds.values()),
            "users_with_methods": db.query(func.count(func.distinct(PaymentMethod.user_id))).filter(PaymentMethod.deleted_at.is_(None)).scalar() or 0}


@router.delete("/wallet/{pm_id}", response_model=Message)
def admin_delete_method(pm_id: int, request: Request, reason: str | None = None, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    pm = db.query(PaymentMethod).filter(PaymentMethod.id == pm_id, PaymentMethod.deleted_at.is_(None)).first()
    if not pm:
        raise NotFoundError("Payment method not found.")
    _fresh(actor)
    n = db.query(Subscription).filter(Subscription.payment_method_id == pm.id).update({"payment_method_id": None})
    pm.deleted_at, pm.is_default, pm.is_active = utcnow(), False, False
    record_audit(db, action="ADMIN_WALLET_METHOD_DELETED", resource_type="PAYMENT_METHOD", actor=actor, resource_id=pm.id, request=request, before={"label": pm.label, "owner": pm.user_id}, metadata={"reason": reason, "unlinked": n})
    notify(db, pm.user, title=f"{pm.label} removed by support", message=reason or "A payment method was removed from your wallet by an administrator.", category=NotificationCategory.PAYMENT, priority=NotificationPriority.HIGH, respect_inapp_pref=False)
    db.commit()
    publish("wallet.changed", user_id=pm.user_id, payload={"id": pm.id, "op": "deleted", "by": "admin"})
    return Message(message=f"Payment method removed; {n} subscription(s) unlinked.")


# ================================================================== SECURITY
def _sec_out(e: SecurityEvent) -> SecurityEventOut:
    o = SecurityEventOut.model_validate(e)
    if e.user:
        o.user_email_masked, o.user_public_id = mask_email(e.user.email), e.user.public_id
    return o


@router.get("/security/metrics", response_model=SecurityMetrics)
@router.get("/security", response_model=SecurityMetrics, include_in_schema=False)
def security_metrics(db: Session = Depends(get_db)):
    now = utcnow()
    d1 = now - timedelta(hours=24)
    top_ips = [{"ip": ip, "count": n} for ip, n in db.query(SecurityEvent.ip_address, func.count(SecurityEvent.id)).filter(SecurityEvent.created_at >= now - timedelta(days=7), SecurityEvent.ip_address.isnot(None)).group_by(SecurityEvent.ip_address).order_by(func.count(SecurityEvent.id).desc()).limit(8).all()]
    by_type = [{"type": t, "count": n} for t, n in db.query(SecurityEvent.event_type, func.count(SecurityEvent.id)).filter(SecurityEvent.created_at >= now - timedelta(days=30)).group_by(SecurityEvent.event_type).order_by(func.count(SecurityEvent.id).desc()).all()]
    admins = db.query(User).filter(User.role.in_([UserRole.ADMIN, UserRole.SUPER_ADMIN]), User.deleted_at.is_(None))
    return SecurityMetrics(
        open_events=db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.resolved.is_(False)).scalar() or 0,
        critical_open=db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.resolved.is_(False), SecurityEvent.severity.in_(["HIGH", "CRITICAL"])).scalar() or 0,
        failed_logins_24h=db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.event_type == "LOGIN_FAILED", SecurityEvent.created_at >= d1).scalar() or 0,
        locked_accounts=db.query(func.count(User.id)).filter(User.locked_until > now).scalar() or 0,
        suspended_accounts=db.query(func.count(User.id)).filter(User.account_status == AccountStatus.SUSPENDED).scalar() or 0,
        banned_accounts=db.query(func.count(User.id)).filter(User.account_status == AccountStatus.BANNED).scalar() or 0,
        active_sessions=db.query(func.count(RefreshSession.id)).filter(RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now).scalar() or 0,
        mfa_enabled_admins=admins.filter(User.mfa_enabled.is_(True)).count(), admins_total=admins.count(), top_ips=top_ips, by_type=by_type)


@router.get("/security/events", response_model=Page[SecurityEventOut])
def security_events(p: PageParams = Depends(page_params), severity: str | None = None, event_type: str | None = None, resolved: bool | None = None, user_id: int | None = None, db: Session = Depends(get_db)):
    q = db.query(SecurityEvent)
    if severity and severity != "all":
        q = q.filter(SecurityEvent.severity == severity.upper())
    if event_type and event_type != "all":
        q = q.filter(SecurityEvent.event_type == event_type)
    if resolved is not None:
        q = q.filter(SecurityEvent.resolved.is_(resolved))
    if user_id:
        q = q.filter(SecurityEvent.user_id == user_id)
    if p.q:
        like = f"%{p.q}%"
        q = q.filter(or_(SecurityEvent.description.ilike(like), SecurityEvent.identifier_attempted.ilike(like), SecurityEvent.ip_address.ilike(like), SecurityEvent.event_type.ilike(like)))
    total = q.count()
    rows = q.order_by(SecurityEvent.created_at.desc()).offset(p.offset).limit(p.page_size).all()
    return Page[SecurityEventOut].build([_sec_out(e) for e in rows], total, p.page, p.page_size)


@router.post("/security/events/{event_id}/resolve", response_model=SecurityEventOut)
def resolve_event(event_id: int, body: ResolveSecurityReq, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    e = db.query(SecurityEvent).filter(SecurityEvent.id == event_id).first()
    if not e:
        raise NotFoundError("Event not found.")
    e.resolved, e.resolved_at, e.resolved_by_user_id, e.resolution_note = True, utcnow(), actor.id, body.note
    record_audit(db, action="SECURITY_EVENT_RESOLVED", resource_type="SECURITY_EVENT", actor=actor, resource_id=e.id, request=request, metadata={"note": body.note})
    db.commit()
    publish("security.event", payload={"id": e.id, "resolved": True}, admin_only=True)
    return _sec_out(e)


@router.post("/security/events/resolve-all", response_model=Message)
def resolve_all(request: Request, severity: str | None = None, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    q = db.query(SecurityEvent).filter(SecurityEvent.resolved.is_(False))
    if severity:
        q = q.filter(SecurityEvent.severity == severity.upper())
    n = q.update({"resolved": True, "resolved_at": utcnow(), "resolved_by_user_id": actor.id, "resolution_note": "Bulk resolved"})
    record_audit(db, action="SECURITY_EVENTS_BULK_RESOLVED", resource_type="SECURITY_EVENT", actor=actor, request=request, metadata={"count": n})
    db.commit()
    publish("security.event", payload={"bulk": n}, admin_only=True)
    return Message(message=f"{n} event(s) resolved.")


@router.get("/security/sessions")
def all_sessions(p: PageParams = Depends(page_params), admin_only: bool = False, db: Session = Depends(get_db)):
    now = utcnow()
    q = db.query(RefreshSession).options(joinedload(RefreshSession.user)).filter(RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now)
    if admin_only:
        q = q.filter(RefreshSession.is_admin_session.is_(True))
    total = q.count()
    rows = q.order_by(RefreshSession.last_used_at.desc().nullslast()).offset(p.offset).limit(p.page_size).all()
    items = [{"session_id": s.session_id, "user_id": s.user.id, "user_public_id": s.user.public_id, "user_name": s.user.full_name, "role": s.user.role.value, "device": s.device_label, "ip": s.ip_address,
              "created_at": s.created_at, "last_used_at": s.last_used_at, "expires_at": s.expires_at, "is_admin_session": s.is_admin_session} for s in rows]
    return Page[dict].build(items, total, p.page, p.page_size)


# ===================================================================== AUDIT
def _audit_out(a: AuditLog) -> AuditLogOut:
    o = AuditLogOut.model_validate(a)
    if a.actor:
        o.actor_public_id, o.actor_name = a.actor.public_id, a.actor.full_name
    if a.target:
        o.target_public_id, o.target_name = a.target.public_id, a.target.full_name
    return o


@router.get("/audit-logs", response_model=Page[AuditLogOut])
@router.get("/audit", response_model=Page[AuditLogOut], include_in_schema=False)
def audit_logs(p: PageParams = Depends(page_params), action: str | None = None, resource_type: str | None = None, actor_user_id: int | None = None, target_user_id: int | None = None,
               status_filter: str | None = Query(None, alias="status"), date_from: datetime | None = None, date_to: datetime | None = None, db: Session = Depends(get_db)):
    q = db.query(AuditLog)
    if action and action != "all":
        q = q.filter(AuditLog.action.ilike(f"%{action}%"))
    if resource_type and resource_type != "all":
        q = q.filter(AuditLog.resource_type == resource_type.upper())
    if actor_user_id:
        q = q.filter(AuditLog.actor_user_id == actor_user_id)
    if target_user_id:
        q = q.filter(AuditLog.target_user_id == target_user_id)
    if status_filter and status_filter != "all":
        q = q.filter(AuditLog.status == status_filter.upper())
    if date_from:
        q = q.filter(AuditLog.created_at >= date_from)
    if date_to:
        q = q.filter(AuditLog.created_at <= date_to)
    if p.q:
        like = f"%{p.q}%"
        q = q.outerjoin(User, AuditLog.actor_user_id == User.id).filter(or_(AuditLog.action.ilike(like), AuditLog.path.ilike(like), AuditLog.ip_address.ilike(like), AuditLog.request_id.ilike(like), User.full_name.ilike(like), User.public_id.ilike(like), AuditLog.metadata_json.ilike(like)))
    total = q.count()
    rows = q.order_by(AuditLog.created_at.desc()).offset(p.offset).limit(p.page_size).all()
    return Page[AuditLogOut].build([_audit_out(a) for a in rows], total, p.page, p.page_size)


@router.get("/audit-logs/facets")
def audit_facets(db: Session = Depends(get_db)):
    return {"actions": [a for (a,) in db.query(AuditLog.action).distinct().order_by(AuditLog.action).all()],
            "resource_types": [r for (r,) in db.query(AuditLog.resource_type).distinct().order_by(AuditLog.resource_type).all()],
            "statuses": [s for (s,) in db.query(AuditLog.status).distinct().all()]}


@router.get("/audit-logs/export.csv")
def audit_export(days: int = Query(30, le=365), db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    import csv
    import io
    rows = db.query(AuditLog).filter(AuditLog.created_at >= utcnow() - timedelta(days=days)).order_by(AuditLog.created_at.desc()).all()
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["timestamp", "request_id", "actor_id", "actor", "role", "target_id", "action", "resource_type", "resource_id", "status", "ip", "method", "path", "metadata"])
    for a in rows:
        w.writerow([a.created_at.isoformat(), a.request_id, a.actor_user_id, a.actor.public_id if a.actor else "", a.actor_role, a.target_user_id, a.action, a.resource_type, a.resource_id, a.status, a.ip_address, a.http_method, a.path, a.metadata_json])
    return Response(("\ufeff" + out.getvalue()).encode(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="paypulse-audit-{days}d.csv"'})


# ================================================================== SETTINGS
def _setting_out(r) -> SystemSettingOut:
    from app.services.settings_service import _cast
    return SystemSettingOut(key=r.key, value=_cast(r.value, r.value_type.value if hasattr(r.value_type, "value") else r.value_type), value_type=(r.value_type.value if hasattr(r.value_type, "value") else r.value_type),
                            group=r.group, label=r.label, description=r.description, is_public=r.is_public, is_editable=r.is_editable, updated_at=r.updated_at)


@router.get("/settings", response_model=List[SystemSettingOut])
@router.get("/system-settings", response_model=List[SystemSettingOut], include_in_schema=False)
def get_system_settings(db: Session = Depends(get_db)):
    return [_setting_out(r) for r in settings_service.rows(db)]


@router.patch("/settings", response_model=List[SystemSettingOut])
@router.put("/settings", response_model=List[SystemSettingOut], include_in_schema=False)
@router.post("/system-settings", response_model=List[SystemSettingOut], include_in_schema=False)
def update_system_settings(body: SystemSettingsUpdate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    if actor.role != UserRole.SUPER_ADMIN and any(k.startswith(("auth.", "limits.", "email.")) for k in body.values):
        raise ForbiddenError("Only a super-admin can change security, e-mail or limit settings.", code="insufficient_role")
    changed = settings_service.update_many(db, body.values, actor.id)
    if changed:
        record_audit(db, action="SYSTEM_SETTINGS_UPDATED", resource_type="SYSTEM_SETTING", actor=actor, request=request, after=changed)
        db.commit()
        publish("settings.changed", payload={"keys": list(changed.keys())})
    return [_setting_out(r) for r in settings_service.rows(db)]


@router.post("/settings/reset/{key}", response_model=SystemSettingOut, dependencies=[Depends(require_super_admin)])
def reset_setting(key: str, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    if key not in settings_service.DEFAULTS:
        raise NotFoundError("Unknown setting.")
    settings_service.update_many(db, {key: settings_service.DEFAULTS[key][0]}, actor.id)
    record_audit(db, action="SYSTEM_SETTING_RESET", resource_type="SYSTEM_SETTING", actor=actor, resource_id=key, request=request)
    db.commit()
    publish("settings.changed", payload={"keys": [key]})
    return next(_setting_out(r) for r in settings_service.rows(db) if r.key == key)


@router.post("/settings/test-email", response_model=Message)
def test_email(request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    res = email_service.send_broadcast(actor.email, actor.full_name, "PayPulse test e-mail", "If you're reading this, SMTP is configured correctly.", None)
    record_audit(db, action="SYSTEM_TEST_EMAIL", resource_type="SYSTEM_SETTING", actor=actor, request=request, metadata={"delivery": res.delivery, "ok": res.ok})
    db.commit()
    if not res.ok:
        raise AppError(f"E-mail delivery failed ({res.delivery}). Check SMTP settings.", code="email_failed", status_code=502)
    return Message(message=f"Test e-mail sent via {res.delivery} to {actor.email}.")


# ================================================================ BROADCASTS
def _audience_query(db: Session, audience: str):
    q = db.query(User).filter(User.deleted_at.is_(None), User.account_status.notin_([AccountStatus.BANNED, AccountStatus.DELETED]))
    if audience == "users":
        q = q.filter(User.role == UserRole.USER)
    elif audience == "admins":
        q = q.filter(User.role.in_([UserRole.ADMIN, UserRole.SUPER_ADMIN]))
    elif audience == "active":
        q = q.filter(User.last_seen_at >= utcnow() - timedelta(days=30))
    elif audience == "unverified":
        q = q.filter(User.email_verified.is_(False))
    return q


def deliver_broadcast(db: Session, b: Broadcast) -> int:
    recipients = _audience_query(db, b.audience.value if hasattr(b.audience, "value") else b.audience).all()
    now = utcnow()
    n = 0
    for u in recipients:
        if db.query(BroadcastReceipt.id).filter_by(broadcast_id=b.id, user_id=u.id).first():
            continue
        db.add(BroadcastReceipt(broadcast_id=b.id, user_id=u.id, delivered_at=now))
        notify(db, u, title=b.title, message=b.message, category=NotificationCategory.SYSTEM, priority=NotificationPriority.HIGH if b.severity in ("warning", "danger") else NotificationPriority.NORMAL,
               action_url=b.action_url, dedupe_key=f"broadcast:{b.id}", respect_inapp_pref=False)
        if b.send_email and (u.notification_preference is None or u.notification_preference.email_broadcasts):
            email_service.send_broadcast(u.email, u.full_name, b.title, b.message, b.action_url)
        n += 1
    b.sent_at, b.recipient_count = now, n
    return n


def _bc_out(db: Session, b: Broadcast) -> BroadcastOut:
    o = BroadcastOut.model_validate(b)
    o.audience = b.audience.value if hasattr(b.audience, "value") else b.audience
    o.read_count = db.query(func.count(BroadcastReceipt.id)).filter(BroadcastReceipt.broadcast_id == b.id, BroadcastReceipt.read_at.isnot(None)).scalar() or 0
    creator = db.query(User.full_name).filter(User.id == b.created_by_user_id).scalar() if b.created_by_user_id else None
    o.created_by_name = creator
    return o


@router.get("/broadcasts", response_model=List[BroadcastOut])
@router.get("/notifications", response_model=List[BroadcastOut], include_in_schema=False)
def list_broadcasts(limit: int = Query(50, le=200), db: Session = Depends(get_db)):
    return [_bc_out(db, b) for b in db.query(Broadcast).order_by(Broadcast.created_at.desc()).limit(limit).all()]


@router.get("/broadcasts/audience-count")
def audience_count(audience: str = "all", db: Session = Depends(get_db)):
    return {"audience": audience, "count": _audience_query(db, audience).count()}


@router.post("/broadcasts", response_model=BroadcastOut, status_code=201)
@router.post("/notifications/broadcast", response_model=BroadcastOut, status_code=201, include_in_schema=False)
def create_broadcast(body: BroadcastCreate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    b = Broadcast(title=body.title.strip(), message=body.message.strip(), audience=BroadcastAudience(body.audience), severity=body.severity, action_url=body.action_url, send_email=body.send_email,
                  scheduled_for=body.scheduled_for, expires_at=body.expires_at, is_pinned=body.is_pinned, created_by_user_id=actor.id)
    db.add(b)
    db.flush()
    now = utcnow()
    if not body.scheduled_for or body.scheduled_for <= now:
        deliver_broadcast(db, b)
    record_audit(db, action="BROADCAST_CREATED", resource_type="BROADCAST", actor=actor, resource_id=b.id, request=request, after={"title": b.title, "audience": body.audience, "recipients": b.recipient_count})
    db.commit()
    publish("broadcast.sent", payload={"id": b.id, "title": b.title}, admin_only=True)
    return _bc_out(db, b)


@router.delete("/broadcasts/{bid}", response_model=Message)
def delete_broadcast(bid: int, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    b = db.query(Broadcast).filter(Broadcast.id == bid).first()
    if not b:
        raise NotFoundError("Broadcast not found.")
    db.query(Notification).filter(Notification.dedupe_key == f"broadcast:{b.id}").delete()
    db.delete(b)
    record_audit(db, action="BROADCAST_DELETED", resource_type="BROADCAST", actor=actor, resource_id=bid, request=request, before={"title": b.title})
    db.commit()
    publish("broadcast.deleted", payload={"id": bid})
    return Message(message="Broadcast withdrawn.")


# ==================================================================== HEALTH
@router.get("/health", response_model=SystemHealth)
@router.get("/system/health", response_model=SystemHealth, include_in_schema=False)
def health(db: Session = Depends(get_db)):
    from app.services.scheduler import scheduler_status
    t0 = time.perf_counter()
    db.execute(text("SELECT 1"))
    latency = round((time.perf_counter() - t0) * 1000, 2)
    db_url = settings.DATABASE_URL
    db_kind = "sqlite" if db_url.startswith("sqlite") else db_url.split(":")[0]
    size = None
    if db_kind == "sqlite":
        path = db_url.replace("sqlite:///", "")
        size = os.path.getsize(path) if os.path.exists(path) else None
    du = shutil.disk_usage(settings.UPLOAD_DIR if os.path.isdir(settings.UPLOAD_DIR) else ".")
    errors = db.query(func.count(AuditLog.id)).filter(AuditLog.status == "FAILURE", AuditLog.created_at >= utcnow() - timedelta(hours=1)).scalar() or 0
    tables = {t: db.execute(text(f"SELECT COUNT(*) FROM {t}")).scalar() for t in ("users", "subscriptions", "payment_methods", "notifications", "audit_logs", "security_events")}
    return SystemHealth(status="ok" if latency < 500 else "degraded", version=settings.VERSION, environment=settings.ENVIRONMENT, uptime_seconds=round(time.time() - _START, 1),
                        database={"kind": db_kind, "latency_ms": latency, "size_bytes": size, "tables": tables}, scheduler=scheduler_status(), websocket=manager.stats(),
                        email={"configured": settings.email_configured, "mode": "smtp" if settings.email_configured else "outbox", "enabled": bool(settings_service.get(db, "email.enabled"))},
                        storage={"upload_dir": settings.UPLOAD_DIR, "free_gb": round(du.free / 1e9, 2), "total_gb": round(du.total / 1e9, 2)}, errors_last_hour=errors, checked_at=utcnow())


@router.post("/system/run-job/{job_id}", response_model=Message, dependencies=[Depends(require_super_admin)])
def run_job(job_id: str, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    from app.services.scheduler import run_job_now
    result = run_job_now(job_id)
    record_audit(db, action="SYSTEM_JOB_RUN", resource_type="SYSTEM", actor=actor, resource_id=job_id, request=request, metadata={"result": str(result)[:500]})
    db.commit()
    return Message(message=f"Job '{job_id}' executed: {result}")


@router.get("/system/websocket")
def ws_stats():
    return manager.stats()



