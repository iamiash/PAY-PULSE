"""Admin users — listing, CRUD, lifecycle actions, sessions, per-user drill-downs."""
from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import page_params, require_admin, require_super_admin
from app.core.config import settings
from app.core.events import force_logout, publish
from app.core.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError
from app.core.security import generate_public_id, get_password_hash, utcnow
from app.db.database import get_db
from app.db.models import (
    AuditLog,
    Budget,
    Notification,
    PaymentMethod,
    RefreshSession,
    SecurityEvent,
    Subscription,
    User,
)
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.subscription import SubscriptionStatus
from app.db.models.user import AccountStatus, UserRole
from app.db.schemas import (
    AdminBulkUserActionReq,
    AdminRoleChangeReq,
    AdminSetPasswordReq,
    AdminUserActionReq,
    AdminUserCreate,
    AdminUserDetail,
    AdminUserRow,
    AdminUserUpdate,
    AuditLogOut,
    Message,
    NotificationOut,
    NotifyUserRequest,
    Page,
    PageParams,
    SecurityEventOut,
    SubscriptionDetailOut,
    UserOut,
    WalletOverview,
)
from app.services import analytics_service, auth_service
from app.services import subscription_service as subsvc
from app.services.audit_service import record_audit, snapshot
from app.services.email_service import email_service
from app.services.notification_service import notify

from ._common import _audit_out, _fresh, _sec_out

router = APIRouter(dependencies=[Depends(require_admin)])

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
    if target.role == UserRole.ADMIN and actor.role != UserRole.SUPER_ADMIN:
        raise ForbiddenError("Only a super-admin can manage an administrator account.", code="insufficient_role")


def _target(user_id: int, db: Session = Depends(get_db), actor: User = Depends(require_admin)) -> User:
    """Load a user and enforce the actor/target privilege rule on every admin read."""
    t = _user_or_404(db, user_id)
    _guard_target(actor, t)
    return t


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
def get_user(user_id: int, db: Session = Depends(get_db), target: User = Depends(_target)):
    u = target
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
def user_sessions(user_id: int, db: Session = Depends(get_db), target: User = Depends(_target)):
    return [{"session_id": s.session_id, "device": s.device_label, "ip": s.ip_address, "user_agent": s.user_agent, "created_at": s.created_at, "last_used_at": s.last_used_at,
             "expires_at": s.expires_at, "is_admin_session": s.is_admin_session} for s in auth_service.active_sessions(db, user_id)]


@router.delete("/users/{user_id}/sessions/{session_id}", response_model=Message)
def revoke_user_session(user_id: int, session_id: str, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin), target: User = Depends(_target)):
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
def user_subscriptions(user_id: int, include_deleted: bool = False, db: Session = Depends(get_db), target: User = Depends(_target)):
    q = db.query(Subscription).filter(Subscription.user_id == user_id)
    if not include_deleted:
        q = q.filter(Subscription.deleted_at.is_(None))
    return [subsvc.serialize(db, s, detail=True) for s in q.order_by(Subscription.next_billing_date).all()]


@router.get("/users/{user_id}/wallet", response_model=WalletOverview)
def user_wallet(user_id: int, db: Session = Depends(get_db), target: User = Depends(_target)):
    from app.api.v1.endpoints.wallet import overview
    return overview(db, target)


@router.get("/users/{user_id}/notifications", response_model=List[NotificationOut])
def user_notifications(user_id: int, limit: int = Query(50, le=200), db: Session = Depends(get_db), target: User = Depends(_target)):
    return [NotificationOut.model_validate(n) for n in db.query(Notification).filter(Notification.user_id == user_id).order_by(Notification.created_at.desc()).limit(limit).all()]


@router.get("/users/{user_id}/analytics")
def user_analytics(user_id: int, period: str = "this_month", db: Session = Depends(get_db), target: User = Depends(_target)):
    return analytics_service.user_analytics(db, target, period)


@router.get("/users/{user_id}/audit", response_model=List[AuditLogOut])
def user_audit(user_id: int, limit: int = Query(50, le=200), db: Session = Depends(get_db), target: User = Depends(_target)):
    rows = db.query(AuditLog).filter(or_(AuditLog.actor_user_id == user_id, AuditLog.target_user_id == user_id)).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return [_audit_out(a) for a in rows]


@router.get("/users/{user_id}/security", response_model=List[SecurityEventOut])
def user_security(user_id: int, limit: int = Query(50, le=200), db: Session = Depends(get_db), target: User = Depends(_target)):
    return [_sec_out(e) for e in db.query(SecurityEvent).filter(SecurityEvent.user_id == user_id).order_by(SecurityEvent.created_at.desc()).limit(limit).all()]


@router.post("/users/{user_id}/notify", response_model=Message)
def notify_user(
    user_id: int,
    body: NotifyUserRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_admin),
    target: User = Depends(_target),
):
    """Send a direct notification to one user.

    FIX: this used to take a raw ``Dict[str, Any]`` and call
    ``NotificationPriority(body.get("priority", "NORMAL"))``. The enum members are
    lowercase, so the *default* path raised ``ValueError`` and returned HTTP 500.
    The request is now validated by ``NotifyUserRequest``, which also normalises
    any casing for backwards compatibility.
    """
    u = target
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