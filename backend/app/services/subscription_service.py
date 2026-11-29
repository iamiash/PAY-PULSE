"""Subscription domain logic: derived fields, status sync, renewals, price history, FX helpers."""
from __future__ import annotations

import calendar
from datetime import date, timedelta
from typing import Dict, Iterable, List, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.events import publish
from app.db.base import utcnow
from app.db.models import BillingEvent, FxRate, PaymentMethod, Subscription, SubscriptionPriceHistory
from app.db.models.subscription import BillingCycle, BillingEventType, SubscriptionStatus
from app.db.schemas.subscription import CategoryOut, PaymentMethodBrief, SubscriptionDetailOut, SubscriptionOut

# ----------------------------------------------------------------------- FX
_fx_cache: Dict[Tuple[str, str], Tuple[float, float]] = {}


def fx_rate(db: Session, frm: str, to: str) -> float:
    if frm == to:
        return 1.0
    import time

    key = (frm, to)
    hit = _fx_cache.get(key)
    if hit and time.time() - hit[1] < 300:
        return hit[0]
    direct = db.query(FxRate).filter(FxRate.base == frm, FxRate.quote == to).order_by(FxRate.as_of.desc()).first()
    if direct:
        rate = float(direct.rate)
    else:
        inverse = db.query(FxRate).filter(FxRate.base == to, FxRate.quote == frm).order_by(FxRate.as_of.desc()).first()
        if inverse and float(inverse.rate):
            rate = 1.0 / float(inverse.rate)
        else:
            # try via BDT pivot
            a = db.query(FxRate).filter(FxRate.base == "BDT", FxRate.quote == frm).order_by(FxRate.as_of.desc()).first()
            b = db.query(FxRate).filter(FxRate.base == "BDT", FxRate.quote == to).order_by(FxRate.as_of.desc()).first()
            rate = (float(b.rate) / float(a.rate)) if (a and b and float(a.rate)) else 1.0
    _fx_cache[key] = (rate, time.time())
    return rate


def to_user_currency(db: Session, amount: float, frm: str, to: str) -> float:
    return float(amount) * fx_rate(db, frm or to, to)


# ------------------------------------------------------------------- dates
def add_cycle(d: date, cycle: BillingCycle, n: int = 1) -> date:
    if cycle == BillingCycle.WEEKLY:
        return d + timedelta(weeks=n)
    if cycle == BillingCycle.ONE_TIME:
        return d
    months = {"Monthly": 1, "Quarterly": 3, "Semi-Annual": 6, "Yearly": 12}[cycle.value] * n
    y, m = divmod(d.month - 1 + months, 12)
    year, month = d.year + y, m + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def next_future_date(start: date, cycle: BillingCycle, today: date) -> date:
    d = start
    guard = 0
    while d < today and cycle != BillingCycle.ONE_TIME and guard < 600:
        d = add_cycle(d, cycle)
        guard += 1
    return d


def monthly_cost_of(s: Subscription) -> float:
    m = s.billing_cycle.months if isinstance(s.billing_cycle, BillingCycle) else BillingCycle(s.billing_cycle).months
    return float(s.cost) / m if m else 0.0


def tenure_months(s: Subscription, today: date | None = None) -> int:
    today = today or utcnow().date()
    return max(0, (today.year - s.purchased_date.year) * 12 + (today.month - s.purchased_date.month))


def derive_status(s: Subscription, today: date) -> SubscriptionStatus:
    if s.status in (SubscriptionStatus.CANCELLED, SubscriptionStatus.PAUSED, SubscriptionStatus.IDLE):
        return s.status
    if s.is_trial and s.trial_end_date and s.trial_end_date >= today:
        return SubscriptionStatus.TRIAL
    if s.end_date and s.end_date < today:
        return SubscriptionStatus.EXPIRED
    if not s.auto_renewal and s.next_billing_date < today:
        return SubscriptionStatus.EXPIRED
    return SubscriptionStatus.ACTIVE


# ------------------------------------------------------------- serializers
def pm_brief(pm: PaymentMethod | None) -> PaymentMethodBrief | None:
    if not pm:
        return None
    b = PaymentMethodBrief.model_validate(pm)
    if pm.kind.value == "mobile" and pm.mobile:
        b.provider = pm.mobile.provider
    elif pm.kind.value == "card" and pm.card:
        b.network = pm.card.network
    elif pm.kind.value == "bank" and pm.bank:
        b.bank_name = pm.bank.bank_name
    return b


def _total_paid(db: Session, sub_id: int) -> float:
    v = db.query(func.coalesce(func.sum(BillingEvent.amount), 0)).filter(
        BillingEvent.subscription_id == sub_id, BillingEvent.event_type.in_([BillingEventType.CHARGE, BillingEventType.RENEWAL, BillingEventType.TRIAL_CONVERTED])
    ).scalar()
    return float(v or 0)


def serialize(db: Session, s: Subscription, detail: bool = False) -> SubscriptionOut:
    today = utcnow().date()
    cls = SubscriptionDetailOut if detail else SubscriptionOut
    out = cls.model_validate(s)
    out.category = CategoryOut.model_validate(s.category)
    out.payment_method = pm_brief(s.payment_method)
    out.monthly_cost = round(monthly_cost_of(s), 2)
    out.yearly_cost = round(out.monthly_cost * 12, 2)
    out.days_until_renewal = (s.next_billing_date - today).days
    out.tenure_months = tenure_months(s, today)
    out.total_paid = round(_total_paid(db, s.id), 2)
    recent = [h for h in s.price_history if (today - h.effective_from).days <= 60 and h.old_cost is not None]
    out.price_changed_recently = bool(recent)
    return out


def base_query(db: Session, user_id: int):
    return (
        db.query(Subscription)
        .options(joinedload(Subscription.category), joinedload(Subscription.payment_method).joinedload(PaymentMethod.card),
                 joinedload(Subscription.payment_method).joinedload(PaymentMethod.bank), joinedload(Subscription.payment_method).joinedload(PaymentMethod.mobile),
                 joinedload(Subscription.price_history))
        .filter(Subscription.user_id == user_id, Subscription.deleted_at.is_(None))
    )


# -------------------------------------------------------------- mutations
def record_price_change(db: Session, s: Subscription, old_cost: float | None, new_cost: float, actor_id: int | None, note: str | None) -> None:
    db.add(SubscriptionPriceHistory(subscription_id=s.id, old_cost=old_cost, new_cost=new_cost, currency=s.currency,
                                    effective_from=utcnow().date(), changed_by_user_id=actor_id, note=note, created_at=utcnow()))


def record_billing(db: Session, s: Subscription, event_type: BillingEventType, billed_on: date, amount: float | None = None,
                   source: str = "system", note: str | None = None) -> BillingEvent:
    period_end = add_cycle(billed_on, s.billing_cycle) if s.billing_cycle != BillingCycle.ONE_TIME else None
    ev = BillingEvent(subscription_id=s.id, user_id=s.user_id, payment_method_id=s.payment_method_id, event_type=event_type,
                      amount=amount if amount is not None else float(s.cost), currency=s.currency, billed_on=billed_on,
                      period_start=billed_on, period_end=period_end, source=source, note=note, created_at=utcnow())
    db.add(ev)
    return ev


def renew(db: Session, s: Subscription, billed_on: date | None = None, amount: float | None = None, source: str = "manual", note: str | None = None) -> None:
    billed_on = billed_on or s.next_billing_date
    record_billing(db, s, BillingEventType.RENEWAL, billed_on, amount, source, note)
    s.last_billed_date = billed_on
    if s.billing_cycle != BillingCycle.ONE_TIME:
        s.next_billing_date = next_future_date(add_cycle(billed_on, s.billing_cycle), s.billing_cycle, utcnow().date())
    if s.status == SubscriptionStatus.EXPIRED:
        s.status = SubscriptionStatus.ACTIVE
        s.status_changed_at = utcnow()


def sync_one(db: Session, s: Subscription, today: date) -> List[str]:
    """Advance auto-renewing subs whose date passed (record billing), expire the rest, convert trials. Returns change tags."""
    changes: List[str] = []
    # trial ended
    if s.is_trial and s.trial_end_date and s.trial_end_date < today:
        s.is_trial = False
        if s.post_trial_cost is not None and float(s.post_trial_cost) != float(s.cost):
            record_price_change(db, s, float(s.cost), float(s.post_trial_cost), None, "Trial converted")
            s.cost = s.post_trial_cost
        record_billing(db, s, BillingEventType.TRIAL_CONVERTED, s.trial_end_date, float(s.cost), "system", "Trial converted to paid")
        changes.append("trial_converted")
    # auto-renew: catch up any missed cycles
    if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL) and s.auto_renewal and s.billing_cycle != BillingCycle.ONE_TIME:
        guard = 0
        while s.next_billing_date < today and guard < 120:
            record_billing(db, s, BillingEventType.RENEWAL, s.next_billing_date, None, "system", "Auto-renewal")
            s.last_billed_date = s.next_billing_date
            s.next_billing_date = add_cycle(s.next_billing_date, s.billing_cycle)
            guard += 1
            changes.append("renewed")
    new_status = derive_status(s, today)
    if new_status != s.status:
        s.status = new_status
        s.status_changed_at = utcnow()
        changes.append(f"status:{new_status.value}")
    return changes


def sync_user(db: Session, user_id: int) -> int:
    today = utcnow().date()
    n = 0
    for s in base_query(db, user_id).all():
        if sync_one(db, s, today):
            n += 1
    if n:
        db.commit()
        publish("subscription.synced", user_id=user_id, payload={"changed": n})
    return n


# ----------------------------------------------------------------- stats
def category_breakdown(db: Session, subs: Iterable[Subscription], cur: str) -> List[Dict]:
    agg: Dict[int, Dict] = {}
    for s in subs:
        c = s.category
        row = agg.setdefault(c.id, {"category_id": c.id, "name": c.name, "color": c.color_hex, "icon": c.icon, "count": 0, "monthly": 0.0})
        row["count"] += 1
        row["monthly"] += to_user_currency(db, monthly_cost_of(s), s.currency, cur)
    total = sum(r["monthly"] for r in agg.values()) or 1
    out = sorted(agg.values(), key=lambda r: -r["monthly"])
    for r in out:
        r["monthly"] = round(r["monthly"], 2)
        r["pct"] = round(r["monthly"] / total * 100, 1)
    return out
