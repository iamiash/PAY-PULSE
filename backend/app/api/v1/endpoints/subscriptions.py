from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import date
from typing import List

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import asc, desc, func, or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, page_params
from app.core.events import publish
from app.core.exceptions import AppError, ForbiddenError, NotFoundError
from app.core.security import utcnow
from app.db.database import get_db
from app.db.models import Category, PaymentMethod, Subscription, SubscriptionShare, User
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.subscription import BillingCycle, BillingEventType, SubscriptionStatus
from app.db.schemas import (
    BulkActionReq,
    CalendarDay,
    CalendarOut,
    CategoryOut,
    Message,
    Page,
    PageParams,
    RenewNowReq,
    ShareCreate,
    ShareOut,
    SubscriptionCreate,
    SubscriptionDetailOut,
    SubscriptionOut,
    SubscriptionStats,
    SubscriptionUpdate,
)
from app.services import settings_service
from app.services import subscription_service as svc
from app.services.audit_service import record_audit, snapshot
from app.services.notification_service import notify

router = APIRouter()
_AUDIT_FIELDS = ("name", "cost", "currency", "billing_cycle", "next_billing_date", "status", "category_id", "payment_method_id", "auto_renewal")
_SORTABLE = {"name": Subscription.name, "cost": Subscription.cost, "next_billing_date": Subscription.next_billing_date,
             "created_at": Subscription.created_at, "status": Subscription.status, "purchased_date": Subscription.purchased_date}


def _get_or_404(db: Session, user: User, sub_id: int) -> Subscription:
    s = svc.base_query(db, user.id).filter(Subscription.id == sub_id).first()
    if not s:
        raise NotFoundError("Subscription not found.")
    return s


def _validate_refs(db: Session, user: User, category_id: int | None, pm_id: int | None) -> None:
    if category_id is not None:
        c = db.query(Category).filter(Category.id == category_id).first()
        if not c or not c.is_active:
            raise AppError("Selected category is not available.", code="invalid_category", status_code=400)
    if pm_id is not None:
        pm = db.query(PaymentMethod).filter(PaymentMethod.id == pm_id, PaymentMethod.user_id == user.id, PaymentMethod.deleted_at.is_(None)).first()
        if not pm:
            raise AppError("Selected payment method was not found in your wallet.", code="invalid_payment_method", status_code=400)


# ------------------------------------------------------------- categories
@router.get("/categories", response_model=List[CategoryOut])
def list_categories(include_inactive: bool = False, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.query(Category)
    if not include_inactive:
        q = q.filter(Category.is_active.is_(True))
    cats = q.order_by(Category.sort_order, Category.name).all()
    counts: dict[int | None, int] = {
        category_id: int(count)
        for category_id, count in db.query(Subscription.category_id, func.count(Subscription.id))
        .filter(Subscription.user_id == user.id, Subscription.deleted_at.is_(None))
        .group_by(Subscription.category_id)
        .all()
    }
    out = []
    for c in cats:
        o = CategoryOut.model_validate(c)
        o.subscriptions_count = counts.get(c.id, 0)
        out.append(o)
    return out


# ------------------------------------------------------------------- list
@router.get("", response_model=Page[SubscriptionOut])
@router.get("/", response_model=Page[SubscriptionOut], include_in_schema=False)
def list_subscriptions(
    p: PageParams = Depends(page_params),
    status_filter: str | None = Query(None, alias="status"),
    category_id: int | None = None,
    payment_method_id: int | None = None,
    billing_cycle: str | None = None,
    is_trial: bool | None = None,
    due_within_days: int | None = Query(None, ge=0, le=365),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    q = svc.base_query(db, user.id)
    if status_filter and status_filter.lower() != "all":
        q = q.filter(Subscription.status == SubscriptionStatus(status_filter))
    if category_id:
        q = q.filter(Subscription.category_id == category_id)
    if payment_method_id:
        q = q.filter(Subscription.payment_method_id == payment_method_id)
    if billing_cycle:
        q = q.filter(Subscription.billing_cycle == BillingCycle(billing_cycle))
    if is_trial is not None:
        q = q.filter(Subscription.is_trial.is_(is_trial))
    if due_within_days is not None:
        today = utcnow().date()
        q = q.filter(Subscription.next_billing_date >= today, Subscription.next_billing_date <= date.fromordinal(today.toordinal() + due_within_days))
    if p.q:
        like = f"%{p.q}%"
        q = q.join(Category).filter(or_(Subscription.name.ilike(like), Subscription.provider.ilike(like), Subscription.associated_email.ilike(like),
                                        Subscription.plan_type.ilike(like), Category.name.ilike(like), Subscription.notes.ilike(like)))
    total = q.count()
    if p.sort:
        field = p.sort.lstrip("-")
        col = _SORTABLE.get(field, Subscription.next_billing_date)
        q = q.order_by(desc(col) if p.sort.startswith("-") else asc(col))
    else:
        q = q.order_by(asc(Subscription.next_billing_date))
    items = [svc.serialize(db, s) for s in q.offset(p.offset).limit(p.page_size).all()]
    return Page[SubscriptionOut].build(items, total, p.page, p.page_size)


@router.get("/search", response_model=List[SubscriptionOut])
def search(q: str = Query(..., min_length=1, max_length=80), limit: int = Query(10, le=50), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    like = f"%{q}%"
    rows = svc.base_query(db, user.id).join(Category).filter(or_(Subscription.name.ilike(like), Subscription.provider.ilike(like), Category.name.ilike(like))).limit(limit).all()
    return [svc.serialize(db, s) for s in rows]


@router.get("/stats", response_model=SubscriptionStats)
def stats(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    cur = user.preference.currency if user.preference else "BDT"
    subs = svc.base_query(db, user.id).all()
    live = [s for s in subs if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL)]
    monthly = sum(svc.to_user_currency(db, svc.monthly_cost_of(s), s.currency, cur) for s in live)
    by_cycle: defaultdict[str, dict[str, float | int]] = defaultdict(lambda: {"count": 0, "monthly": 0.0})
    by_kind: defaultdict[str, dict[str, float | int]] = defaultdict(lambda: {"count": 0, "monthly": 0.0})
    for s in live:
        by_cycle[s.billing_cycle.value]["count"] += 1
        by_cycle[s.billing_cycle.value]["monthly"] += svc.to_user_currency(db, svc.monthly_cost_of(s), s.currency, cur)
        k = s.payment_method.kind.value if s.payment_method else "none"
        by_kind[k]["count"] += 1
        by_kind[k]["monthly"] += svc.to_user_currency(db, svc.monthly_cost_of(s), s.currency, cur)
    cnt = lambda st: sum(1 for s in subs if s.status == st)  # noqa: E731
    return SubscriptionStats(
        total=len(subs), active=cnt(SubscriptionStatus.ACTIVE), trial=cnt(SubscriptionStatus.TRIAL), paused=cnt(SubscriptionStatus.PAUSED),
        expired=cnt(SubscriptionStatus.EXPIRED), cancelled=cnt(SubscriptionStatus.CANCELLED), monthly_total=round(monthly, 2), yearly_total=round(monthly * 12, 2),
        by_category=svc.category_breakdown(db, live, cur),
        by_cycle=[{"cycle": k, **{kk: round(vv, 2) if isinstance(vv, float) else vv for kk, vv in v.items()}} for k, v in by_cycle.items()],
        by_payment_kind=[{"kind": k, **{kk: round(vv, 2) if isinstance(vv, float) else vv for kk, vv in v.items()}} for k, v in by_kind.items()],
        currency=cur,
    )


@router.get("/calendar", response_model=CalendarOut)
def calendar_view(month: str | None = Query(None, pattern=r"^\d{4}-\d{2}$"), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    today = utcnow().date()
    y, m = (int(month[:4]), int(month[5:7])) if month else (today.year, today.month)
    first, last = date(y, m, 1), date(y, m, calendar.monthrange(y, m)[1])
    cur = user.preference.currency if user.preference else "BDT"
    days: dict = defaultdict(lambda: {"total": 0.0, "items": []})
    for s in svc.base_query(db, user.id).filter(Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL])).all():
        # project every occurrence within the month
        d = s.next_billing_date
        # walk backwards to cover months in the past
        while d > first and s.billing_cycle != BillingCycle.ONE_TIME:
            prev = svc.add_cycle(d, s.billing_cycle, -1)
            if prev < first:
                break
            d = prev
        guard = 0
        while d <= last and guard < 40:
            if d >= first:
                amt = svc.to_user_currency(db, float(s.cost), s.currency, cur)
                days[d]["total"] += amt
                days[d]["items"].append({"id": s.id, "name": s.name, "amount": round(amt, 2), "currency": cur, "logo_url": s.logo_url,
                                         "category": s.category.name, "color": s.category.color_hex, "status": s.status.value, "is_trial": s.is_trial,
                                         "payment": s.payment_method.masked_identifier if s.payment_method else None})
            if s.billing_cycle == BillingCycle.ONE_TIME:
                break
            d = svc.add_cycle(d, s.billing_cycle)
            guard += 1
    out_days = [CalendarDay(date=d, total=round(v["total"], 2), items=v["items"]) for d, v in sorted(days.items())]
    return CalendarOut(month=f"{y:04d}-{m:02d}", currency=cur, total=round(sum(v["total"] for v in days.values()), 2), days=out_days)


@router.get("/upcoming", response_model=List[SubscriptionOut])
def upcoming(days: int = Query(30, ge=1, le=365), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    today = utcnow().date()
    rows = svc.base_query(db, user.id).filter(Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL]),
                                              Subscription.next_billing_date >= today, Subscription.next_billing_date <= date.fromordinal(today.toordinal() + days)
                                              ).order_by(Subscription.next_billing_date).all()
    return [svc.serialize(db, s) for s in rows]


@router.post("/sync", response_model=Message)
def sync_now(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = svc.sync_user(db, user.id)
    return Message(message=f"{n} subscription(s) updated.")


# ----------------------------------------------------------------- create
@router.post("", response_model=SubscriptionOut, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=SubscriptionOut, status_code=status.HTTP_201_CREATED, include_in_schema=False)
def create_subscription(body: SubscriptionCreate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    limit = int(settings_service.get(db, "limits.max_subscriptions_per_user"))
    if db.query(func.count(Subscription.id)).filter(Subscription.user_id == user.id, Subscription.deleted_at.is_(None)).scalar() >= limit:
        raise ForbiddenError(f"You have reached the limit of {limit} subscriptions.", code="limit_reached")
    _validate_refs(db, user, body.category_id, body.payment_method_id)
    data = body.model_dump(exclude={"status"})
    data["billing_cycle"] = BillingCycle(data["billing_cycle"])
    s = Subscription(user_id=user.id, **data)
    today = utcnow().date()
    s.status = SubscriptionStatus(body.status) if body.status else svc.derive_status(s, today)
    s.status_changed_at = utcnow()
    db.add(s)
    db.flush()
    svc.record_price_change(db, s, None, float(s.cost), user.id, "Initial price")
    svc.record_billing(db, s, BillingEventType.TRIAL_START if s.is_trial else BillingEventType.CHARGE, s.purchased_date, 0.0 if s.is_trial else float(s.cost), "manual", "Initial purchase")
    if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL):
        svc.sync_one(db, s, today)  # catch up past cycles for backdated purchases
    db.flush()
    db.refresh(s)
    record_audit(db, action="SUBSCRIPTION_CREATED", resource_type="SUBSCRIPTION", actor=user, resource_id=s.id, request=request, after=snapshot(s, _AUDIT_FIELDS))
    notify(db, user, title=f"{s.name} added", message=f"Tracking {s.name} — {s.currency} {float(s.cost):,.2f} {s.billing_cycle.value.lower()}. Next renewal {s.next_billing_date:%d %b %Y}.",
           category=NotificationCategory.ACCOUNT, subscription_id=s.id, action_url=f"/subscriptions/{s.id}", respect_inapp_pref=False)
    db.commit()
    publish("subscription.created", user_id=user.id, payload={"id": s.id, "name": s.name}, actor_user_id=user.id)
    return svc.serialize(db, _get_or_404(db, user, s.id))


# ------------------------------------------------------------------- read
@router.get("/{sub_id}", response_model=SubscriptionDetailOut)
def get_subscription(sub_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    return svc.serialize(db, s, detail=True)


# ----------------------------------------------------------------- update
@router.patch("/{sub_id}", response_model=SubscriptionOut)
@router.put("/{sub_id}", response_model=SubscriptionOut, include_in_schema=False)
def update_subscription(sub_id: int, body: SubscriptionUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    data = body.model_dump(exclude_unset=True)
    note = data.pop("price_change_note", None)
    _validate_refs(db, user, data.get("category_id"), data.get("payment_method_id"))
    before = snapshot(s, _AUDIT_FIELDS)
    old_cost, old_status = float(s.cost), s.status
    if "billing_cycle" in data:
        data["billing_cycle"] = BillingCycle(data["billing_cycle"])
    if "status" in data and data["status"] is not None:
        data["status"] = SubscriptionStatus(data["status"])
    for k, v in data.items():
        setattr(s, k, v)
    if s.next_billing_date < s.purchased_date:
        raise AppError("Next billing date cannot be before the purchase date.", code="invalid_dates", status_code=400)
    if "cost" in data and float(s.cost) != old_cost:
        svc.record_price_change(db, s, old_cost, float(s.cost), user.id, note)
        direction = "increased" if float(s.cost) > old_cost else "decreased"
        notify(db, user, title=f"Price {direction}: {s.name}", message=f"{s.name} changed from {s.currency} {old_cost:,.2f} to {s.currency} {float(s.cost):,.2f}.",
               category=NotificationCategory.PRICE, priority=NotificationPriority.HIGH if direction == "increased" else NotificationPriority.NORMAL,
               subscription_id=s.id, action_url=f"/subscriptions/{s.id}")
    if "status" not in data:
        s.status = svc.derive_status(s, utcnow().date())
    if s.status != old_status:
        s.status_changed_at = utcnow()
    record_audit(db, action="SUBSCRIPTION_UPDATED", resource_type="SUBSCRIPTION", actor=user, resource_id=s.id, request=request, before=before, after=snapshot(s, _AUDIT_FIELDS))
    db.commit()
    publish("subscription.updated", user_id=user.id, payload={"id": s.id, "fields": list(data.keys())}, actor_user_id=user.id)
    return svc.serialize(db, _get_or_404(db, user, s.id))


# ---------------------------------------------------------------- actions
def _set_status(db: Session, user: User, s: Subscription, st: SubscriptionStatus, request: Request, action: str) -> None:
    before = s.status
    s.status = st
    s.status_changed_at = utcnow()
    if st == SubscriptionStatus.CANCELLED:
        s.auto_renewal = False
        s.end_date = s.end_date or s.next_billing_date
    record_audit(db, action=action, resource_type="SUBSCRIPTION", actor=user, resource_id=s.id, request=request, before={"status": before.value}, after={"status": st.value})
    db.commit()
    publish("subscription.updated", user_id=user.id, payload={"id": s.id, "status": st.value}, actor_user_id=user.id)


@router.post("/{sub_id}/pause", response_model=SubscriptionOut)
def pause(sub_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    _set_status(db, user, s, SubscriptionStatus.PAUSED, request, "SUBSCRIPTION_PAUSED")
    return svc.serialize(db, _get_or_404(db, user, s.id))


@router.post("/{sub_id}/resume", response_model=SubscriptionOut)
def resume(sub_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    today = utcnow().date()
    if s.next_billing_date < today:
        s.next_billing_date = svc.next_future_date(s.next_billing_date, s.billing_cycle, today)
    s.auto_renewal = True
    _set_status(db, user, s, SubscriptionStatus.ACTIVE, request, "SUBSCRIPTION_RESUMED")
    return svc.serialize(db, _get_or_404(db, user, s.id))


@router.post("/{sub_id}/cancel", response_model=SubscriptionOut)
def cancel(sub_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    _set_status(db, user, s, SubscriptionStatus.CANCELLED, request, "SUBSCRIPTION_CANCELLED")
    notify(db, user, title=f"{s.name} cancelled", message=f"You'll keep access until {s.end_date:%d %b %Y}. We'll stop reminders.",
           category=NotificationCategory.ACCOUNT, subscription_id=s.id, respect_inapp_pref=False)
    db.commit()
    return svc.serialize(db, _get_or_404(db, user, s.id))


@router.post("/{sub_id}/renew", response_model=SubscriptionOut)
def renew_now(sub_id: int, body: RenewNowReq, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    svc.renew(db, s, body.billed_on, body.amount, "manual", body.note)
    record_audit(db, action="SUBSCRIPTION_RENEWED", resource_type="SUBSCRIPTION", actor=user, resource_id=s.id, request=request, metadata=body.model_dump())
    db.commit()
    publish("subscription.updated", user_id=user.id, payload={"id": s.id, "renewed": True}, actor_user_id=user.id)
    return svc.serialize(db, _get_or_404(db, user, s.id))


@router.post("/{sub_id}/mark-used", response_model=SubscriptionOut)
def mark_used(sub_id: int, request: Request, rating: int | None = Query(None, ge=1, le=5), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    s.last_used_at = utcnow().date()
    if rating:
        s.usage_rating = rating
    db.commit()
    publish("subscription.updated", user_id=user.id, payload={"id": s.id, "used": True})
    return svc.serialize(db, _get_or_404(db, user, s.id))


# ----------------------------------------------------------------- delete
@router.delete("/{sub_id}", response_model=Message)
def delete_subscription(sub_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    name = s.name
    s.deleted_at = utcnow()
    record_audit(db, action="SUBSCRIPTION_DELETED", resource_type="SUBSCRIPTION", actor=user, resource_id=sub_id, request=request, before={"name": name})
    db.commit()
    publish("subscription.deleted", user_id=user.id, payload={"id": sub_id, "name": name, "restorable": True}, actor_user_id=user.id)
    return Message(message=f"{name} deleted. You can restore it from Trash within 30 days.")


@router.get("/trash/list", response_model=List[SubscriptionOut])
def trash(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.query(Subscription).filter(Subscription.user_id == user.id, Subscription.deleted_at.isnot(None)).order_by(Subscription.deleted_at.desc()).all()
    return [svc.serialize(db, s) for s in rows]


@router.post("/{sub_id}/restore", response_model=SubscriptionOut)
def restore(sub_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = db.query(Subscription).filter(Subscription.id == sub_id, Subscription.user_id == user.id, Subscription.deleted_at.isnot(None)).first()
    if not s:
        raise NotFoundError("Nothing to restore.")
    s.deleted_at = None
    record_audit(db, action="SUBSCRIPTION_RESTORED", resource_type="SUBSCRIPTION", actor=user, resource_id=s.id, request=request)
    db.commit()
    publish("subscription.created", user_id=user.id, payload={"id": s.id, "restored": True})
    return svc.serialize(db, _get_or_404(db, user, s.id))


# ------------------------------------------------------------------- bulk
@router.post("/bulk", response_model=Message)
def bulk(body: BulkActionReq, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.query(Subscription).filter(Subscription.user_id == user.id, Subscription.id.in_(body.ids))
    if body.action == "restore":
        q = q.filter(Subscription.deleted_at.isnot(None))
    else:
        q = q.filter(Subscription.deleted_at.is_(None))
    rows = q.all()
    if not rows:
        raise NotFoundError("No matching subscriptions.")
    if body.action == "set_category":
        _validate_refs(db, user, body.category_id, None)
    if body.action == "set_payment_method":
        _validate_refs(db, user, None, body.payment_method_id)
    for s in rows:
        if body.action == "pause":
            s.status, s.status_changed_at = SubscriptionStatus.PAUSED, utcnow()
        elif body.action == "resume":
            s.status, s.auto_renewal, s.status_changed_at = SubscriptionStatus.ACTIVE, True, utcnow()
        elif body.action == "cancel":
            s.status, s.auto_renewal, s.status_changed_at = SubscriptionStatus.CANCELLED, False, utcnow()
        elif body.action == "delete":
            s.deleted_at = utcnow()
        elif body.action == "restore":
            s.deleted_at = None
        elif body.action == "set_category":
            if body.category_id is None:
                raise AppError("A category is required for this action.", code="category_required", status_code=400)
            s.category_id = body.category_id
        elif body.action == "set_payment_method":
            s.payment_method_id = body.payment_method_id
    record_audit(db, action=f"SUBSCRIPTION_BULK_{body.action.upper()}", resource_type="SUBSCRIPTION", actor=user, request=request, metadata={"ids": [s.id for s in rows]})
    db.commit()
    publish("subscription.bulk", user_id=user.id, payload={"action": body.action, "count": len(rows)})
    return Message(message=f"{body.action.replace('_', ' ').title()} applied to {len(rows)} subscription(s).")


# ----------------------------------------------------------------- shares
@router.get("/{sub_id}/shares", response_model=List[ShareOut])
def list_shares(sub_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    return [ShareOut.model_validate(x) for x in s.shares]


@router.post("/{sub_id}/shares", response_model=ShareOut, status_code=201)
def add_share(sub_id: int, body: ShareCreate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    total = sum(float(x.share_percent) for x in s.shares) + body.share_percent
    if total > 100.0001:
        raise AppError(f"Shares would exceed 100% (currently {total - body.share_percent:.0f}%).", code="share_overflow", status_code=400)
    member = db.query(User).filter(User.email == (body.member_email or "").lower()).first() if body.member_email else None
    sh = SubscriptionShare(subscription_id=s.id, member_user_id=member.id if member else None, member_name=body.member_name, member_email=body.member_email,
                           share_percent=body.share_percent, share_amount=round(float(s.cost) * body.share_percent / 100, 2), is_payer=body.is_payer)
    s.is_shared = True
    db.add(sh)
    record_audit(db, action="SUBSCRIPTION_SHARE_ADDED", resource_type="SUBSCRIPTION", actor=user, resource_id=s.id, request=request, after=body.model_dump())
    db.commit()
    publish("subscription.updated", user_id=user.id, payload={"id": s.id, "shares": True})
    return ShareOut.model_validate(sh)


@router.delete("/{sub_id}/shares/{share_id}", response_model=Message)
def remove_share(sub_id: int, share_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _get_or_404(db, user, sub_id)
    sh = next((x for x in s.shares if x.id == share_id), None)
    if not sh:
        raise NotFoundError("Share not found.")
    db.delete(sh)
    db.flush()
    s.is_shared = len([x for x in s.shares if x.id != share_id]) > 0
    record_audit(db, action="SUBSCRIPTION_SHARE_REMOVED", resource_type="SUBSCRIPTION", actor=user, resource_id=s.id, request=request)
    db.commit()
    publish("subscription.updated", user_id=user.id, payload={"id": s.id, "shares": True})
    return Message(message="Member removed.")
