"""Admin wallet — cross-user payment-method overview."""
from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import page_params, require_admin
from app.core.events import publish
from app.core.exceptions import NotFoundError
from app.core.security import mask_email, utcnow
from app.db.database import get_db
from app.db.models import PaymentMethod, Subscription, User
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.wallet import PaymentKind
from app.db.schemas import AdminWalletRow, Message, Page, PageParams
from app.services.audit_service import record_audit
from app.services.notification_service import notify

from ._common import _fresh

router = APIRouter(dependencies=[Depends(require_admin)])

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
    counts: dict[int | None, int] = {
        payment_method_id: int(count)
        for payment_method_id, count in db.query(Subscription.payment_method_id, func.count(Subscription.id))
        .filter(Subscription.payment_method_id.in_([r.id for r in rows] or [0]), Subscription.deleted_at.is_(None))
        .group_by(Subscription.payment_method_id)
        .all()
    }
    out = []
    for pm in rows:
        detail = pm.bank.bank_name if pm.bank else (f"{pm.card.network} {pm.card.card_category}" if pm.card else (pm.mobile.provider.title() if pm.mobile else ""))
        out.append(AdminWalletRow(id=pm.id, kind=pm.kind.value, label=pm.label, masked_identifier=pm.masked_identifier, detail=detail, is_default=pm.is_default, is_active=pm.is_active,
                                  subscriptions_count=counts.get(pm.id, 0), created_at=pm.created_at, owner_id=pm.user.id, owner_user_id=pm.user.public_id, owner_name=pm.user.full_name, owner_email_masked=mask_email(pm.user.email)))
    return Page[AdminWalletRow].build(out, total, p.page, p.page_size)


@router.get("/wallet/summary")
def wallet_summary(db: Session = Depends(get_db)):
    kinds: dict[PaymentKind, int] = {
        kind: int(count)
        for kind, count in db.query(PaymentMethod.kind, func.count(PaymentMethod.id))
        .filter(PaymentMethod.deleted_at.is_(None))
        .group_by(PaymentMethod.kind)
        .all()
    }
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