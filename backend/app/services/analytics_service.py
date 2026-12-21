"""User & platform analytics — computed from billing_events facts + live subscriptions. No hardcoded values."""
from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from typing import Any, Dict, List, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.db.models import AuditLog, BillingEvent, PaymentMethod, RefreshSession, SecurityEvent, Subscription, User
from app.db.models.subscription import BillingCycle, BillingEventType, SubscriptionStatus
from app.db.models.user import AccountStatus, UserRole
from app.services.subscription_service import add_cycle, base_query, monthly_cost_of, to_user_currency

PAID = (BillingEventType.CHARGE, BillingEventType.RENEWAL, BillingEventType.TRIAL_CONVERTED)


def _month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def _month_label(k: str) -> str:
    y, m = int(k[:4]), int(k[5:7])
    return f"{calendar.month_abbr[m]} {y}"


def month_range(months: int, end: date | None = None) -> List[str]:
    end = end or date.today()
    keys = []
    y, m = end.year, end.month
    for _ in range(months):
        keys.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            m, y = 12, y - 1
    return list(reversed(keys))


def period_bounds(period: str, start: date | None, end: date | None) -> Tuple[date, date, str]:
    today = date.today()
    p = (period or "this_month").lower().replace(" ", "_")
    if p == "custom" and start and end:
        return start, end, "Custom"
    if p in ("this_month",):
        return today.replace(day=1), today, "This Month"
    if p == "last_month":
        first = today.replace(day=1) - timedelta(days=1)
        return first.replace(day=1), first, "Last Month"
    if p in ("last_3_months", "quarter"):
        return (today.replace(day=1) - timedelta(days=62)).replace(day=1), today, "Last 3 Months"
    if p in ("last_6_months",):
        return (today.replace(day=1) - timedelta(days=153)).replace(day=1), today, "Last 6 Months"
    if p in ("this_year", "ytd"):
        return today.replace(month=1, day=1), today, "This Year"
    if p in ("last_12_months", "year"):
        return (today.replace(day=1) - timedelta(days=335)).replace(day=1), today, "Last 12 Months"
    if p == "all_time":
        return date(2000, 1, 1), today, "All Time"
    return today.replace(day=1), today, "This Month"


# ======================================================================= USER
def user_analytics(db: Session, user: User, period: str = "this_month", start: date | None = None, end: date | None = None) -> Dict[str, Any]:
    cur = user.preference.currency if user.preference else "BDT"
    p_start, p_end, label = period_bounds(period, start, end)
    subs = base_query(db, user.id).all()
    live = [s for s in subs if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL)]
    conv = lambda amt, c: to_user_currency(db, float(amt), c, cur)  # noqa: E731

    # ---- actual spend from billing facts in period
    events = db.query(BillingEvent).filter(BillingEvent.user_id == user.id, BillingEvent.event_type.in_(PAID), BillingEvent.billed_on >= p_start, BillingEvent.billed_on <= p_end).all()
    spent = sum(conv(e.amount, e.currency) for e in events)
    # previous period (same length)
    length = (p_end - p_start).days + 1
    prev_start, prev_end = p_start - timedelta(days=length), p_start - timedelta(days=1)
    prev_events = db.query(BillingEvent).filter(BillingEvent.user_id == user.id, BillingEvent.event_type.in_(PAID), BillingEvent.billed_on >= prev_start, BillingEvent.billed_on <= prev_end).all()
    prev_spent = sum(conv(e.amount, e.currency) for e in prev_events)
    delta = round((spent - prev_spent) / prev_spent * 100, 1) if prev_spent else None

    monthly_commit = sum(conv(monthly_cost_of(s), s.currency) for s in live)

    # ---- 12-month trend (facts + forward projection for current month)
    keys = month_range(12)
    trend = {k: 0.0 for k in keys}
    for e in db.query(BillingEvent).filter(BillingEvent.user_id == user.id, BillingEvent.event_type.in_(PAID), BillingEvent.billed_on >= date.fromisoformat(keys[0] + "-01")).all():
        k = _month_key(e.billed_on)
        if k in trend:
            trend[k] += conv(e.amount, e.currency)
    # ---- 6-month forecast from live subs
    today = date.today()
    forecast: Dict[str, float] = {}
    for i in range(1, 7):
        y, m = divmod(today.month - 1 + i, 12)
        forecast[f"{today.year + y:04d}-{m + 1:02d}"] = 0.0
    for s in live:
        if s.billing_cycle == BillingCycle.ONE_TIME:
            continue
        d = s.next_billing_date
        guard = 0
        while guard < 24 and _month_key(d) <= max(forecast):
            k = _month_key(d)
            if k in forecast:
                forecast[k] += conv(s.cost, s.currency)
            d = add_cycle(d, s.billing_cycle)
            guard += 1

    # ---- category / cycle / payment
    by_cat: Dict[str, Dict] = {}
    for s in live:
        r = by_cat.setdefault(s.category.name, {"category": s.category.name, "color": s.category.color_hex, "icon": s.category.icon, "amount": 0.0, "count": 0})
        r["amount"] += conv(monthly_cost_of(s), s.currency)
        r["count"] += 1
    tot = sum(r["amount"] for r in by_cat.values()) or 1
    cats = sorted(by_cat.values(), key=lambda r: -r["amount"])
    for r in cats:
        r["amount"] = round(r["amount"], 2)
        r["percentage"] = round(r["amount"] / tot * 100, 1)

    by_cycle: defaultdict[str, float] = defaultdict(float)
    by_pay: defaultdict[str, Dict[str, Any]] = defaultdict(lambda: {"amount": 0.0, "count": 0})
    for s in live:
        by_cycle[s.billing_cycle.value] += conv(monthly_cost_of(s), s.currency)
        k = (s.payment_method.label if s.payment_method else "Unassigned")
        by_pay[k]["amount"] += conv(monthly_cost_of(s), s.currency)
        by_pay[k]["count"] += 1
        by_pay[k]["kind"] = s.payment_method.kind.value if s.payment_method else "none"

    # ---- highlights
    most_exp = max(live, key=lambda s: conv(monthly_cost_of(s), s.currency), default=None)
    cheapest = min(live, key=lambda s: conv(monthly_cost_of(s), s.currency), default=None)
    longest = max(live, key=lambda s: (today - s.purchased_date).days, default=None)
    price_ups = [h for s in subs for h in s.price_history if h.old_cost is not None and float(h.new_cost) > float(h.old_cost) and (today - h.effective_from).days <= 90]

    lifetime = db.query(func.coalesce(func.sum(BillingEvent.amount), 0)).filter(BillingEvent.user_id == user.id, BillingEvent.event_type.in_(PAID)).scalar()

    return {
        "period": label, "start": p_start, "end": p_end, "currency": cur,
        "kpis": {
            "spent_in_period": round(spent, 2), "spent_prev_period": round(prev_spent, 2), "delta_pct": delta,
            "monthly_commitment": round(monthly_commit, 2), "yearly_projection": round(monthly_commit * 12, 2),
            "avg_per_subscription": round(monthly_commit / len(live), 2) if live else 0,
            "active_count": len(live), "trial_count": sum(1 for s in live if s.status == SubscriptionStatus.TRIAL),
            "paused_count": sum(1 for s in subs if s.status == SubscriptionStatus.PAUSED),
            "lifetime_spend": round(float(lifetime or 0), 2), "price_increases_90d": len(price_ups),
            "daily_burn": round(monthly_commit / 30.4, 2),
        },
        "spending_trend": [{"month": k, "label": _month_label(k), "amount": round(v, 2)} for k, v in trend.items()],
        "forecast": [{"month": k, "label": _month_label(k), "amount": round(v, 2)} for k, v in forecast.items()],
        "spending_by_category": cats,
        "by_cycle": [{"cycle": k, "amount": round(v, 2)} for k, v in sorted(by_cycle.items(), key=lambda kv: -kv[1])],
        "by_payment_method": [{"label": k, **{kk: (round(vv, 2) if isinstance(vv, float) else vv) for kk, vv in v.items()}} for k, v in sorted(by_pay.items(), key=lambda kv: -kv[1]["amount"])],
        "highlights": {
            "most_expensive": {"id": most_exp.id, "name": most_exp.name, "monthly": round(conv(monthly_cost_of(most_exp), most_exp.currency), 2), "category": most_exp.category.name} if most_exp else None,
            "cheapest": {"id": cheapest.id, "name": cheapest.name, "monthly": round(conv(monthly_cost_of(cheapest), cheapest.currency), 2)} if cheapest else None,
            "longest_running": {"id": longest.id, "name": longest.name, "since": longest.purchased_date, "months": (today.year - longest.purchased_date.year) * 12 + today.month - longest.purchased_date.month} if longest else None,
            "recent_price_increases": [{"subscription_id": h.subscription_id, "name": next((s.name for s in subs if s.id == h.subscription_id), ""), "old": float(h.old_cost), "new": float(h.new_cost), "date": h.effective_from} for h in price_ups[:5]],
        },
        "top_subscriptions": [{"id": s.id, "name": s.name, "logo_url": s.logo_url, "category": s.category.name, "color": s.category.color_hex, "monthly": round(conv(monthly_cost_of(s), s.currency), 2), "share_pct": round(conv(monthly_cost_of(s), s.currency) / (monthly_commit or 1) * 100, 1)} for s in sorted(live, key=lambda s: -conv(monthly_cost_of(s), s.currency))[:8]],
    }


def smart_savings(db: Session, user: User) -> Dict[str, Any]:
    """Data-driven savings opportunities (no heuristics on names)."""
    cur = user.preference.currency if user.preference else "BDT"
    conv = lambda amt, c: to_user_currency(db, float(amt), c, cur)  # noqa: E731
    subs = [s for s in base_query(db, user.id).all() if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL)]
    today = date.today()
    tips: List[Dict[str, Any]] = []

    # unused (no last_used or > 45 days, or usage rating <= 2)
    for s in subs:
        idle_days = (today - s.last_used_at).days if s.last_used_at else None
        if (idle_days is not None and idle_days > 45) or (s.usage_rating is not None and s.usage_rating <= 2):
            tips.append({"type": "unused", "subscription_id": s.id, "name": s.name, "monthly_saving": round(conv(monthly_cost_of(s), s.currency), 2),
                         "reason": f"Not used for {idle_days} days" if idle_days else f"You rated usage {s.usage_rating}/5", "action": "Consider cancelling or pausing"})
    # duplicates in the same category with same account type
    by_cat = defaultdict(list)
    for s in subs:
        by_cat[(s.category_id, s.account_type)].append(s)
    for _key, group in by_cat.items():
        if len(group) >= 2 and group[0].category.name.lower() in ("streaming", "music", "cloud storage", "vpn", "ai tools", "productivity", "news"):
            cheapest = min(group, key=lambda s: conv(monthly_cost_of(s), s.currency))
            others = [s for s in group if s.id != cheapest.id]
            tips.append({"type": "duplicate", "category": group[0].category.name, "subscriptions": [{"id": s.id, "name": s.name} for s in group],
                         "monthly_saving": round(sum(conv(monthly_cost_of(s), s.currency) for s in others), 2), "reason": f"{len(group)} overlapping {group[0].category.name} services",
                         "action": f"Keep {cheapest.name}, review the rest"})
    # monthly → yearly switch (assume ~16% discount typical, flagged as estimate)
    for s in subs:
        if s.billing_cycle == BillingCycle.MONTHLY and (today - s.purchased_date).days > 180:
            est = conv(float(s.cost), s.currency) * 12 * 0.16
            tips.append({"type": "annual_switch", "subscription_id": s.id, "name": s.name, "monthly_saving": round(est / 12, 2), "yearly_saving": round(est, 2),
                         "reason": "Long-running monthly plan", "action": "Ask provider for an annual plan (≈16% typical saving, estimate)"})
    # trials ending soon
    for s in subs:
        if s.is_trial and s.trial_end_date and 0 <= (s.trial_end_date - today).days <= 7:
            tips.append({"type": "trial_ending", "subscription_id": s.id, "name": s.name, "monthly_saving": round(conv(s.post_trial_cost or s.cost, s.currency), 2),
                         "reason": f"Trial ends {s.trial_end_date:%d %b}", "action": "Decide before you get charged"})
    # price increases
    for s in subs:
        for h in s.price_history[:1]:
            if h.old_cost is not None and float(h.new_cost) > float(h.old_cost) and (today - h.effective_from).days <= 90:
                tips.append({"type": "price_increase", "subscription_id": s.id, "name": s.name, "monthly_saving": round(conv(float(h.new_cost) - float(h.old_cost), s.currency), 2),
                             "reason": f"Price rose {((float(h.new_cost) - float(h.old_cost)) / float(h.old_cost) * 100):.0f}% on {h.effective_from:%d %b}", "action": "Compare alternatives"})
    potential = round(sum(t.get("monthly_saving", 0) for t in tips), 2)
    monthly = round(sum(conv(monthly_cost_of(s), s.currency) for s in subs), 2)
    return {"currency": cur, "monthly_spend": monthly, "potential_monthly_saving": potential, "potential_yearly_saving": round(potential * 12, 2),
            "health_score": max(0, min(100, int(100 - (potential / monthly * 100 if monthly else 0)))), "opportunities": sorted(tips, key=lambda t: -t.get("monthly_saving", 0))}


# =================================================================== PLATFORM
def _pct_delta(cur: float, prev: float) -> float | None:
    return round((cur - prev) / prev * 100, 1) if prev else (100.0 if cur else 0.0)


def platform_metrics(db: Session) -> Dict[str, Any]:
    now = datetime.now(UTC)
    d30, d60, d7 = now - timedelta(days=30), now - timedelta(days=60), now - timedelta(days=7)
    U = db.query(User).filter(User.deleted_at.is_(None))
    total_users = U.count()
    new_30 = U.filter(User.created_at >= d30).count()
    new_prev = U.filter(User.created_at >= d60, User.created_at < d30).count()
    active_7 = U.filter(User.last_seen_at >= d7).count()
    active_prev = U.filter(User.last_seen_at >= d7 - timedelta(days=7), User.last_seen_at < d7).count()
    verified = U.filter(User.email_verified.is_(True)).count()
    S = db.query(Subscription).filter(Subscription.deleted_at.is_(None))
    total_subs = S.count()
    active_subs = S.filter(Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL])).count()
    new_subs_30 = S.filter(Subscription.created_at >= d30).count()
    new_subs_prev = S.filter(Subscription.created_at >= d60, Subscription.created_at < d30).count()
    # tracked MRR in BDT
    mrr = 0.0
    for s in S.filter(Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL])).all():
        mrr += to_user_currency(db, monthly_cost_of(s), s.currency, "BDT")
    pm_total = db.query(func.count(PaymentMethod.id)).filter(PaymentMethod.deleted_at.is_(None)).scalar() or 0
    sec_open = db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.resolved.is_(False)).scalar() or 0
    sec_crit = db.query(func.count(SecurityEvent.id)).filter(SecurityEvent.resolved.is_(False), SecurityEvent.severity.in_(["HIGH", "CRITICAL"])).scalar() or 0
    sessions = db.query(func.count(RefreshSession.id)).filter(RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > now).scalar() or 0
    # sparkline: last 14 days user signups
    spark_users = []
    spark_subs = []
    for i in range(13, -1, -1):
        d0 = (now - timedelta(days=i)).replace(hour=0, minute=0, second=0, microsecond=0)
        d1 = d0 + timedelta(days=1)
        spark_users.append(U.filter(User.created_at >= d0, User.created_at < d1).count())
        spark_subs.append(S.filter(Subscription.created_at >= d0, Subscription.created_at < d1).count())
    status_counts: dict[AccountStatus, int] = {
        status: int(count)
        for status, count in db.query(User.account_status, func.count(User.id))
        .filter(User.deleted_at.is_(None))
        .group_by(User.account_status)
        .all()
    }
    sc = lambda st: status_counts.get(st, 0)  # noqa: E731
    cards = [
        {"key": "total_users", "label": "Total users", "value": total_users, "delta_pct": _pct_delta(new_30, new_prev), "trend": spark_users, "format": "int"},
        {"key": "active_users", "label": "Active (7d)", "value": active_7, "delta_pct": _pct_delta(active_7, active_prev), "format": "int"},
        {"key": "new_users", "label": "New (30d)", "value": new_30, "delta_pct": _pct_delta(new_30, new_prev), "format": "int"},
        {"key": "verified_pct", "label": "E-mail verified", "value": round(verified / total_users * 100, 1) if total_users else 0, "format": "pct"},
        {"key": "active_subscriptions", "label": "Active subscriptions", "value": active_subs, "delta_pct": _pct_delta(new_subs_30, new_subs_prev), "trend": spark_subs, "format": "int"},
        {"key": "tracked_mrr", "label": "Tracked monthly spend", "value": round(mrr, 2), "format": "money"},
        {"key": "payment_methods", "label": "Payment methods", "value": pm_total, "format": "int"},
        {"key": "security_open", "label": "Open security events", "value": sec_open, "delta_pct": None, "format": "int"},
        {"key": "suspended", "label": "Suspended", "value": sc(AccountStatus.SUSPENDED), "format": "int"},
        {"key": "banned", "label": "Banned", "value": sc(AccountStatus.BANNED), "format": "int"},
        {"key": "sessions", "label": "Live sessions", "value": sessions, "format": "int"},
        {"key": "critical_alerts", "label": "High/critical alerts", "value": sec_crit, "format": "int"},
    ]
    return {"generated_at": now, "currency": "BDT", "cards": cards,
            "totals": {"users": total_users, "subscriptions": total_subs, "active_subscriptions": active_subs, "payment_methods": pm_total, "pending_verification": sc(AccountStatus.PENDING_VERIFICATION),
                       "deactivated": sc(AccountStatus.DEACTIVATED), "admins": U.filter(User.role.in_([UserRole.ADMIN, UserRole.SUPER_ADMIN])).count()}}


def platform_charts(db: Session, months: int = 12) -> Dict[str, Any]:
    keys = month_range(months)
    first = date.fromisoformat(keys[0] + "-01")
    ug = {k: 0 for k in keys}
    for (ca,) in db.query(User.created_at).filter(User.deleted_at.is_(None), User.created_at >= datetime.combine(first, datetime.min.time(), tzinfo=UTC)).all():
        k = _month_key(ca.date())
        if k in ug:
            ug[k] += 1
    sg = {k: 0 for k in keys}
    for (ca,) in db.query(Subscription.created_at).filter(Subscription.deleted_at.is_(None), Subscription.created_at >= datetime.combine(first, datetime.min.time(), tzinfo=UTC)).all():
        k = _month_key(ca.date())
        if k in sg:
            sg[k] += 1
    rev = {k: 0.0 for k in keys}
    for e in db.query(BillingEvent).filter(BillingEvent.event_type.in_(PAID), BillingEvent.billed_on >= first).all():
        k = _month_key(e.billed_on)
        if k in rev:
            rev[k] += to_user_currency(db, float(e.amount), e.currency, "BDT")
    live = db.query(Subscription).options(joinedload(Subscription.category), joinedload(Subscription.payment_method)).filter(Subscription.deleted_at.is_(None), Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL])).all()
    cat: defaultdict[tuple[str, str | None], float] = defaultdict(float)
    kind: defaultdict[str, int] = defaultdict(int)
    top: defaultdict[str, Dict[str, Any]] = defaultdict(lambda: {"count": 0, "monthly": 0.0})
    for s in live:
        cat[(s.category.name, s.category.color_hex)] += to_user_currency(db, monthly_cost_of(s), s.currency, "BDT")
        kind[s.payment_method.kind.value if s.payment_method else "none"] += 1
        top[s.name.strip().title()]["count"] += 1
        top[s.name.strip().title()]["monthly"] += to_user_currency(db, monthly_cost_of(s), s.currency, "BDT")
    st: dict[SubscriptionStatus, int] = {
        status: int(count)
        for status, count in db.query(Subscription.status, func.count(Subscription.id))
        .filter(Subscription.deleted_at.is_(None))
        .group_by(Subscription.status)
        .all()
    }
    sec = {}
    since = datetime.now(UTC) - timedelta(days=13)
    for i in range(14):
        sec[(since + timedelta(days=i)).date().isoformat()] = 0
    for (ca,) in db.query(SecurityEvent.created_at).filter(SecurityEvent.created_at >= since).all():
        k = ca.date().isoformat()
        if k in sec:
            sec[k] += 1
    # Daily/weekly signup buckets so the dashboard timeframe toggle is real, not cosmetic.
    today = datetime.now(UTC).date()
    ug_daily_map = {(today - timedelta(days=i)).isoformat(): 0 for i in range(29, -1, -1)}
    weeks: dict[str, int] = {}
    for w in range(11, -1, -1):
        week_start = today - timedelta(days=today.weekday()) - timedelta(weeks=w)
        weeks[week_start.strftime("%d %b")] = 0
    for (ca,) in db.query(User.created_at).filter(User.deleted_at.is_(None), User.created_at >= datetime.combine(today - timedelta(days=90), datetime.min.time(), tzinfo=UTC)).all():
        d = ca.date()
        if d.isoformat() in ug_daily_map:
            ug_daily_map[d.isoformat()] += 1
        week_key = (d - timedelta(days=d.weekday())).strftime("%d %b")
        if week_key in weeks:
            weeks[week_key] += 1

    def _session_users(since: datetime) -> int:
        return db.query(func.count(func.distinct(RefreshSession.user_id))).filter(RefreshSession.last_used_at >= since).scalar() or 0

    now = datetime.now(UTC)
    activity_history = []
    for k in keys:
        yr, mo = int(k[:4]), int(k[5:])
        m_start = datetime(yr, mo, 1, tzinfo=UTC)
        m_end = datetime(yr, mo, calendar.monthrange(yr, mo)[1], 23, 59, 59, tzinfo=UTC)
        activity_history.append({
            "period": _month_label(k),
            "dau": 0, "wau": 0,
            "mau": db.query(func.count(func.distinct(RefreshSession.user_id))).filter(
                RefreshSession.last_used_at >= m_start, RefreshSession.last_used_at <= m_end).scalar() or 0,
        })

    return {
        "user_growth": [{"label": _month_label(k), "value": v} for k, v in ug.items()],
        "user_growth_daily": [{"label": k2[5:], "value": v} for k2, v in ug_daily_map.items()],
        "user_growth_weekly": [{"label": k2, "value": v} for k2, v in weeks.items()],
        "user_growth_monthly": [{"label": _month_label(k), "value": v} for k, v in ug.items()],
        "active_users_trend": {"dau": _session_users(now - timedelta(days=1)), "wau": _session_users(now - timedelta(days=7)),
                               "mau": _session_users(now - timedelta(days=30)), "history": activity_history},
        "subscription_growth": [{"label": _month_label(k), "value": v} for k, v in sg.items()],
        "revenue_tracked": [{"label": _month_label(k), "value": round(v, 2)} for k, v in rev.items()],
        "category_distribution": [{"label": n, "value": round(v, 2), "extra": {"color": c}} for (n, c), v in sorted(cat.items(), key=lambda kv: -kv[1])],
        "payment_kind_distribution": [{"label": k, "value": v} for k, v in kind.items()],
        "status_distribution": [{"label": (k.value if hasattr(k, "value") else str(k)), "value": v} for k, v in st.items()],
        "security_by_day": [{"label": k[5:], "value": v} for k, v in sec.items()],
        "top_services": [{"label": n, "value": v["count"], "extra": {"monthly": round(v["monthly"], 2)}} for n, v in sorted(top.items(), key=lambda kv: -kv[1]["count"])[:10]],
    }


def platform_analytics(db: Session, period: str = "last_12_months") -> Dict[str, Any]:
    charts = platform_charts(db, 12)
    metrics = platform_metrics(db)
    now = datetime.now(UTC)
    U = db.query(User).filter(User.deleted_at.is_(None))
    # churn: users who became DEACTIVATED/DELETED in last 30d vs active start
    d30 = now - timedelta(days=30)
    churned = db.query(func.count(AuditLog.id)).filter(AuditLog.action.in_(["ACCOUNT_DEACTIVATED", "ACCOUNT_DELETED"]), AuditLog.created_at >= d30).scalar() or 0
    cancelled = db.query(func.count(AuditLog.id)).filter(AuditLog.action == "SUBSCRIPTION_CANCELLED", AuditLog.created_at >= d30).scalar() or 0
    total_users = metrics["totals"]["users"]
    # cohorts: signup month → % still active (last_seen within 30d)
    cohorts = []
    for k in month_range(6):
        first = datetime.fromisoformat(k + "-01T00:00:00+00:00")
        y, m = int(k[:4]), int(k[5:7])
        nxt = datetime(y + (m == 12), (m % 12) + 1, 1, tzinfo=UTC)
        c = U.filter(User.created_at >= first, User.created_at < nxt)
        size = c.count()
        retained = c.filter(User.last_seen_at >= d30).count()
        cohorts.append({"cohort": _month_label(k), "size": size, "retained": retained, "retention_pct": round(retained / size * 100, 1) if size else 0})
    countries = [{"country": c or "Unknown", "users": n} for c, n in db.query(User.country, func.count(User.id)).filter(User.deleted_at.is_(None)).group_by(User.country).order_by(func.count(User.id).desc()).limit(12).all()]
    trials_total = db.query(func.count(Subscription.id)).filter(Subscription.deleted_at.is_(None), Subscription.trial_end_date.isnot(None)).scalar() or 0
    trials_converted = db.query(func.count(BillingEvent.id)).filter(BillingEvent.event_type == BillingEventType.TRIAL_CONVERTED).scalar() or 0
    trials_live = db.query(func.count(Subscription.id)).filter(Subscription.deleted_at.is_(None), Subscription.is_trial.is_(True)).scalar() or 0
    cyc: dict[BillingCycle, int] = {
        cycle: int(count)
        for cycle, count in db.query(Subscription.billing_cycle, func.count(Subscription.id))
        .filter(Subscription.deleted_at.is_(None))
        .group_by(Subscription.billing_cycle)
        .all()
    }
    return {
        "period": period, "currency": "BDT",
        "kpis": {**{c["key"]: c["value"] for c in metrics["cards"]}, "churned_users_30d": churned, "cancelled_subs_30d": cancelled,
                 "churn_rate_pct": round(churned / total_users * 100, 2) if total_users else 0,
                 "avg_subs_per_user": round(metrics["totals"]["subscriptions"] / total_users, 2) if total_users else 0,
                 "arpu_monthly": round(metrics["cards"][5]["value"] / total_users, 2) if total_users else 0},
        "mrr_by_month": [{"month": p["label"], "amount": p["value"]} for p in charts["revenue_tracked"]],
        "new_users_by_month": [{"month": p["label"], "count": p["value"]} for p in charts["user_growth"]],
        "churn": {"users_30d": churned, "subscriptions_30d": cancelled},
        "category_share": [{"category": p["label"], "monthly": p["value"], "color": p["extra"]["color"]} for p in charts["category_distribution"]],
        "top_services": [{"name": p["label"], "users": p["value"], "monthly": p["extra"]["monthly"]} for p in charts["top_services"]],
        "cycle_mix": [{"cycle": (k.value if hasattr(k, "value") else str(k)), "count": v} for k, v in cyc.items()],
        "payment_mix": [{"kind": p["label"], "count": p["value"]} for p in charts["payment_kind_distribution"]],
        "cohort_retention": cohorts, "country_distribution": countries,
        "trial_funnel": {"started": trials_total, "live": trials_live, "converted": trials_converted, "conversion_pct": round(trials_converted / trials_total * 100, 1) if trials_total else 0},
    }