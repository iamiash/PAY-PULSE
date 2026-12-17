"""Admin subscriptions — cross-user listing and moderation."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import page_params, require_admin
from app.core.events import publish
from app.core.exceptions import AppError, NotFoundError
from app.core.security import mask_email, utcnow
from app.db.database import get_db
from app.db.models import Category, Subscription, User
from app.db.models.notification import NotificationCategory
from app.db.models.subscription import SubscriptionStatus
from app.db.schemas import (
    AdminSubscriptionRow,
    AdminSubscriptionUpdate,
    Message,
    Page,
    PageParams,
    SubscriptionDetailOut,
)
from app.services import subscription_service as subsvc
from app.services.audit_service import record_audit, snapshot
from app.services.notification_service import notify

router = APIRouter(dependencies=[Depends(require_admin)])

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