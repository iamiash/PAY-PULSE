"""Background jobs (APScheduler). Every job opens its own session and is idempotent (dedupe keys)."""
from __future__ import annotations

import calendar
import logging
from datetime import UTC, datetime, timedelta
from typing import Any, Dict, List

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.core.events import publish
from app.core.security import utcnow
from app.db.database import SessionLocal
from app.db.models import BillingEvent, Broadcast, Budget, EmailToken, Notification, RefreshSession, Subscription, User
from app.db.models.notification import NotificationCategory, NotificationPriority
from app.db.models.subscription import SubscriptionStatus
from app.db.models.user import AccountStatus

BLOCKED = (AccountStatus.SUSPENDED, AccountStatus.BANNED, AccountStatus.DEACTIVATED, AccountStatus.DELETED)
from app.services import settings_service
from app.services import subscription_service as subsvc
from app.services.email_service import email_service
from app.services.notification_service import get_prefs, notify

log = logging.getLogger("paypulse.scheduler")
_scheduler: BackgroundScheduler | None = None
_last_runs: Dict[str, Dict[str, Any]] = {}


def _parse_days(raw: Any, fallback: List[int]) -> List[int]:
    try:
        return sorted({int(x) for x in str(raw).split(",") if str(x).strip()}, reverse=True)
    except Exception:
        return fallback


def _job(fn):
    def wrapper():
        started = utcnow()
        db = SessionLocal()
        try:
            result = fn(db)
            db.commit()
            _last_runs[fn.__name__] = {"ok": True, "at": started, "result": result}
            return result
        except Exception as exc:  # pragma: no cover
            db.rollback()
            log.exception("job %s failed", fn.__name__)
            _last_runs[fn.__name__] = {"ok": False, "at": started, "error": str(exc)}
            return {"error": str(exc)}
        finally:
            db.close()
    wrapper.__name__ = fn.__name__
    return wrapper


# ----------------------------------------------------------------- jobs
@_job
def sync_subscriptions(db: Session) -> Dict[str, int]:
    """Advance renewals / expire / convert trials for every live subscription."""
    today = utcnow().date()
    changed_users: Dict[int, int] = {}
    q = db.query(Subscription).filter(Subscription.deleted_at.is_(None), Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL, SubscriptionStatus.PAUSED]))
    n = 0
    for s in q.yield_per(200):
        changes = subsvc.sync_one(db, s, today)
        if changes:
            n += 1
            changed_users[s.user_id] = changed_users.get(s.user_id, 0) + 1
            if "renewed" in changes:
                notify(db, s.user, title=f"{s.name} renewed", message=f"{s.currency} {float(s.cost):,.2f} charged on {s.last_billed_date:%d %b}. Next renewal {s.next_billing_date:%d %b %Y}.",
                       category=NotificationCategory.RENEWAL, subscription_id=s.id, action_url=f"/subscriptions/{s.id}", dedupe_key=f"renewed:{s.id}:{s.last_billed_date}")
            if "trial_converted" in changes:
                notify(db, s.user, title=f"{s.name} trial ended", message=f"Your trial converted to a paid plan at {s.currency} {float(s.cost):,.2f}.", category=NotificationCategory.TRIAL,
                       priority=NotificationPriority.HIGH, subscription_id=s.id, dedupe_key=f"trialconv:{s.id}")
            if any(c.startswith("status:EXPIRED") for c in changes):
                notify(db, s.user, title=f"{s.name} expired", message="The billing date passed without auto-renewal. Renew it or archive it.", category=NotificationCategory.RENEWAL,
                       subscription_id=s.id, action_url=f"/subscriptions/{s.id}", dedupe_key=f"expired:{s.id}:{s.next_billing_date}")
    db.flush()
    for uid, cnt in changed_users.items():
        publish("subscription.synced", user_id=uid, payload={"changed": cnt})
    return {"subscriptions_changed": n, "users": len(changed_users)}


@_job
def send_renewal_reminders(db: Session) -> Dict[str, int]:
    today = utcnow().date()
    default_days = _parse_days(settings_service.get(db, "billing.reminder_days"), [7, 3, 1])
    trial_days = _parse_days(settings_service.get(db, "billing.trial_reminder_days"), [3, 1])
    sent = 0
    q = (db.query(Subscription).options(joinedload(Subscription.user).joinedload(User.notification_preference), joinedload(Subscription.payment_method))
         .filter(Subscription.deleted_at.is_(None), Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL]), Subscription.reminder_enabled.is_(True)))
    for s in q.yield_per(200):
        u = s.user
        if u.account_status in BLOCKED:
            continue
        prefs = get_prefs(db, u)
        days = _parse_days(s.reminder_days, default_days) if s.reminder_days else (_parse_days(u.preference.default_reminder_days, default_days) if u.preference and u.preference.default_reminder_days else default_days)
        # renewal
        delta = (s.next_billing_date - today).days
        if delta in days or delta == 0:
            when = "today" if delta == 0 else ("tomorrow" if delta == 1 else f"in {delta} days")
            amt = f"{s.currency} {float(s.cost):,.2f}"
            pay = f" via {s.payment_method.label}" if s.payment_method else ""
            n = notify(db, u, title=f"{s.name} renews {when}", message=f"{amt} will be charged on {s.next_billing_date:%a, %d %b}{pay}.", category=NotificationCategory.RENEWAL,
                       priority=NotificationPriority.HIGH if delta <= 1 else NotificationPriority.NORMAL, subscription_id=s.id, action_url=f"/subscriptions/{s.id}",
                       dedupe_key=f"reminder:{s.id}:{s.next_billing_date}:{delta}")
            if n is not None:
                sent += 1
                if prefs.email_renewals and settings_service.get(db, "email.enabled"):
                    res = email_service.send_renewal_reminder(u.email, u.full_name, s.name, amt, delta, f"{s.next_billing_date:%A, %d %B %Y}", s.id)
                    if res.ok:
                        n.emailed_at = utcnow()
        # trial end
        if s.is_trial and s.trial_end_date:
            tdelta = (s.trial_end_date - today).days
            if tdelta in trial_days or tdelta == 0:
                cost = s.post_trial_cost if s.post_trial_cost is not None else s.cost
                n = notify(db, u, title=f"{s.name} trial ends {'today' if tdelta == 0 else f'in {tdelta} day' + ('s' if tdelta > 1 else '')}",
                           message=f"After the trial you'll pay {s.currency} {float(cost):,.2f} {s.billing_cycle.value.lower()}. Cancel now if you don't need it.",
                           category=NotificationCategory.TRIAL, priority=NotificationPriority.HIGH, subscription_id=s.id, action_url=f"/subscriptions/{s.id}",
                           dedupe_key=f"trial:{s.id}:{s.trial_end_date}:{tdelta}")
                if n is not None:
                    sent += 1
    return {"reminders_sent": sent}


@_job
def check_budgets(db: Session) -> Dict[str, int]:
    from app.api.v1.endpoints.budgets import compute
    alerts = 0
    month_key = utcnow().strftime("%Y-%m")
    for b in db.query(Budget).options(joinedload(Budget.user), joinedload(Budget.category)).filter(Budget.is_active.is_(True)).all():
        u = b.user
        if u.account_status in BLOCKED:
            continue
        out = compute(db, u, b)
        if out.status == "ok":
            continue
        label = b.category.name if b.category else "Overall"
        title = f"{label} budget {'exceeded' if out.status == 'exceeded' else f'at {out.used_pct:.0f}%'}"
        n = notify(db, u, title=title, message=f"{b.currency} {out.spent:,.2f} of {b.currency} {float(b.limit_amount):,.2f} ({b.period}).", category=NotificationCategory.BUDGET,
                   priority=NotificationPriority.HIGH if out.status == "exceeded" else NotificationPriority.NORMAL, action_url="/analytics", dedupe_key=f"budget:{b.id}:{month_key}:{out.status}")
        if n is not None:
            alerts += 1
            b.last_alerted_at = utcnow()
            if get_prefs(db, u).email_budget and settings_service.get(db, "email.enabled"):
                email_service.send_budget_alert(u.email, u.full_name, label, out.used_pct, f"{b.currency} {out.spent:,.2f}", f"{b.currency} {float(b.limit_amount):,.2f}")
    # user-level monthly cap from preferences
    for u in db.query(User).options(joinedload(User.preference)).filter(User.deleted_at.is_(None), User.account_status.notin_(BLOCKED)).all():
        cap = u.preference.monthly_budget_cap if u.preference else None
        if not cap:
            continue
        cur = u.preference.currency
        live = [s for s in subsvc.base_query(db, u.id).all() if s.status in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL)]
        monthly = sum(subsvc.to_user_currency(db, subsvc.monthly_cost_of(s), s.currency, cur) for s in live)
        pct = monthly / float(cap) * 100 if cap else 0
        threshold = int(settings_service.get(db, "billing.budget_alert_pct") or 80)
        if pct >= threshold:
            st = "exceeded" if pct >= 100 else "warning"
            n = notify(db, u, title=f"Monthly cap {'exceeded' if st == 'exceeded' else f'at {pct:.0f}%'}", message=f"Your subscriptions total {cur} {monthly:,.2f}/month against a cap of {cur} {float(cap):,.2f}.",
                       category=NotificationCategory.BUDGET, priority=NotificationPriority.HIGH, action_url="/analytics", dedupe_key=f"cap:{u.id}:{month_key}:{st}")
            if n is not None:
                alerts += 1
    return {"budget_alerts": alerts}


@_job
def monthly_digest(db: Session) -> Dict[str, int]:
    today = utcnow().date()
    if today.day != int(settings_service.get(db, "billing.monthly_digest_day") or 1):
        return {"skipped": 1}
    if not settings_service.get(db, "email.enabled"):
        return {"disabled": 1}
    last = today.replace(day=1) - timedelta(days=1)
    first = last.replace(day=1)
    label = f"{calendar.month_name[last.month]} {last.year}"
    sent = 0
    for u in db.query(User).options(joinedload(User.preference)).filter(User.deleted_at.is_(None), User.account_status.notin_(BLOCKED)).all():
        if not get_prefs(db, u).email_monthly_digest:
            continue
        cur = u.preference.currency if u.preference else settings.DEFAULT_CURRENCY
        events = db.query(BillingEvent).options(joinedload(BillingEvent.subscription)).filter(BillingEvent.user_id == u.id, BillingEvent.billed_on >= first, BillingEvent.billed_on <= last).all()
        if not events:
            continue
        rows = [{"name": e.subscription.name if e.subscription else "—", "amount": f"{cur} {subsvc.to_user_currency(db, float(e.amount), e.currency, cur):,.2f}", "date": f"{e.billed_on:%d %b}"} for e in events]
        total = sum(subsvc.to_user_currency(db, float(e.amount), e.currency, cur) for e in events)
        upcoming = [{"name": s.name, "date": f"{s.next_billing_date:%d %b}", "amount": f"{s.currency} {float(s.cost):,.2f}"} for s in subsvc.base_query(db, u.id)
                    .filter(Subscription.next_billing_date <= today + timedelta(days=31), Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL])).order_by(Subscription.next_billing_date).limit(10)]
        res = email_service.send_monthly_digest(u.email, u.full_name, label, rows, f"{cur} {total:,.2f}", upcoming)
        notify(db, u, title=f"Your {label} summary is ready", message=f"You spent {cur} {total:,.2f} across {len(events)} charges last month.", category=NotificationCategory.SYSTEM,
               action_url="/reports", dedupe_key=f"digest:{u.id}:{first:%Y-%m}")
        sent += 1 if res.ok else 0
    return {"digests_sent": sent}


@_job
def deliver_scheduled_broadcasts(db: Session) -> Dict[str, int]:
    from app.api.v1.endpoints.admin.broadcasts import deliver_broadcast
    now = utcnow()
    n = 0
    for b in db.query(Broadcast).filter(Broadcast.sent_at.is_(None), Broadcast.scheduled_for.isnot(None), Broadcast.scheduled_for <= now).all():
        n += deliver_broadcast(db, b)
        publish("broadcast.sent", payload={"id": b.id}, admin_only=True)
    return {"recipients": n}


@_job
def cleanup(db: Session) -> Dict[str, int]:
    now = utcnow()
    tokens = db.query(EmailToken).filter((EmailToken.expires_at < now - timedelta(days=7)) | (EmailToken.used_at.isnot(None) & (EmailToken.used_at < now - timedelta(days=7)))).delete(synchronize_session=False)
    sessions = db.query(RefreshSession).filter((RefreshSession.expires_at < now - timedelta(days=30)) | (RefreshSession.revoked_at < now - timedelta(days=30))).delete(synchronize_session=False)
    old_notifs = db.query(Notification).filter(Notification.is_read.is_(True), Notification.created_at < now - timedelta(days=180)).delete(synchronize_session=False)
    purged_subs = db.query(Subscription).filter(Subscription.deleted_at < now - timedelta(days=30)).delete(synchronize_session=False)
    # unlock expired lockouts
    unlocked = db.query(User).filter(User.locked_until.isnot(None), User.locked_until < now).update({"locked_until": None, "failed_login_attempts": 0}, synchronize_session=False)
    return {"tokens": tokens, "sessions": sessions, "notifications": old_notifs, "purged_subscriptions": purged_subs, "unlocked": unlocked}


@_job
def card_expiry_alerts(db: Session) -> Dict[str, int]:
    from app.db.models import PaymentCardDetail, PaymentMethod
    today = utcnow().date()
    n = 0
    for c in db.query(PaymentCardDetail).join(PaymentMethod).options(joinedload(PaymentCardDetail.method).joinedload(PaymentMethod.user)).filter(PaymentMethod.deleted_at.is_(None)).all():
        months_left = (c.expiry_year - today.year) * 12 + (c.expiry_month - today.month)
        if months_left in (1, 0) or months_left < 0:
            pm = c.method
            state = "has expired" if months_left < 0 else ("expires this month" if months_left == 0 else "expires next month")
            linked = db.query(func.count(Subscription.id)).filter(Subscription.payment_method_id == pm.id, Subscription.deleted_at.is_(None)).scalar() or 0
            if notify(db, pm.user, title=f"{pm.label} {state}", message=f"{linked} subscription(s) use this card. Update it to avoid failed renewals.", category=NotificationCategory.PAYMENT,
                      priority=NotificationPriority.HIGH, action_url="/wallet", dedupe_key=f"cardexp:{pm.id}:{c.expiry_year}-{c.expiry_month}:{max(months_left, -1)}", respect_inapp_pref=False) is not None:
                n += 1
    return {"card_alerts": n}


JOBS = {
    "sync_subscriptions": (sync_subscriptions, IntervalTrigger(minutes=30), "Advance renewals, expire, convert trials"),
    "send_renewal_reminders": (send_renewal_reminders, CronTrigger(hour=8, minute=0), "Daily renewal & trial reminders"),
    "check_budgets": (check_budgets, CronTrigger(hour=8, minute=15), "Budget threshold alerts"),
    "card_expiry_alerts": (card_expiry_alerts, CronTrigger(day=1, hour=9), "Card expiry warnings"),
    "monthly_digest": (monthly_digest, CronTrigger(hour=7, minute=30), "Monthly e-mail digest"),
    "deliver_scheduled_broadcasts": (deliver_scheduled_broadcasts, IntervalTrigger(minutes=1), "Scheduled broadcasts"),
    "cleanup": (cleanup, CronTrigger(hour=3, minute=0), "Purge expired tokens/sessions, trash"),
}


def start_scheduler() -> None:
    global _scheduler
    if not settings.SCHEDULER_ENABLED or _scheduler:
        return
    _scheduler = BackgroundScheduler(timezone=settings.SCHEDULER_TIMEZONE, job_defaults={"coalesce": True, "max_instances": 1, "misfire_grace_time": 3600})
    for jid, (fn, trig, _) in JOBS.items():
        _scheduler.add_job(fn, trig, id=jid, replace_existing=True)
    _scheduler.start()
    # run the essentials once at boot so state is fresh after downtime
    _scheduler.add_job(sync_subscriptions, "date", run_date=datetime.now(UTC) + timedelta(seconds=5), id="boot_sync")
    _scheduler.add_job(send_renewal_reminders, "date", run_date=datetime.now(UTC) + timedelta(seconds=15), id="boot_reminders")
    log.info("scheduler started with %d jobs", len(JOBS))


def stop_scheduler() -> None:
    global _scheduler
    if _scheduler:
        _scheduler.shutdown(wait=False)
        _scheduler = None


def run_job_now(job_id: str) -> Any:
    if job_id not in JOBS:
        raise KeyError(job_id)
    return JOBS[job_id][0]()


def scheduler_status() -> Dict[str, Any]:
    running = bool(_scheduler and _scheduler.running)
    jobs = []
    for jid, (fn, _, desc) in JOBS.items():
        j = _scheduler.get_job(jid) if _scheduler else None
        lr = _last_runs.get(fn.__name__)
        jobs.append({"id": jid, "description": desc, "next_run": j.next_run_time if j else None, "last_run": lr})
    return {"running": running, "enabled": settings.SCHEDULER_ENABLED, "timezone": settings.SCHEDULER_TIMEZONE, "jobs": jobs}
