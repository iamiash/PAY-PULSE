from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.database import get_db
from app.db.models import Category, Currency, FxRate, Subscription, User
from app.db.models.subscription import SubscriptionStatus
from app.db.models.user import AccountStatus
from app.services import settings_service

router = APIRouter()


@router.get("/settings")
def public_settings(db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Non-sensitive platform configuration for the UI (branding, defaults, feature flags)."""
    pub = settings_service.public_settings(db)
    return {**pub, "version": settings.VERSION, "environment": settings.ENVIRONMENT, "password_min_length": pub.get("auth.password_min_length", settings.PASSWORD_MIN_LENGTH),
            "supported_currencies": [{"code": c.code, "name": c.name, "symbol": c.symbol, "decimals": c.decimals} for c in db.query(Currency).filter(Currency.is_active.is_(True)).order_by(Currency.code).all()],
            "categories": [{"id": c.id, "name": c.name, "slug": c.slug, "icon": c.icon, "color_hex": c.color_hex} for c in db.query(Category).filter(Category.is_active.is_(True)).order_by(Category.sort_order).all()]}


@router.get("/stats")
def landing_stats(db: Session = Depends(get_db)) -> Dict[str, Any]:
    if not settings_service.get(db, "ui.show_landing_stats"):
        return {"enabled": False}
    return {"enabled": True,
            "users": db.query(func.count(User.id)).filter(User.deleted_at.is_(None), User.account_status == AccountStatus.ACTIVE).scalar() or 0,
            "subscriptions_tracked": db.query(func.count(Subscription.id)).filter(Subscription.deleted_at.is_(None)).scalar() or 0,
            "active_subscriptions": db.query(func.count(Subscription.id)).filter(Subscription.deleted_at.is_(None), Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL])).scalar() or 0,
            "categories": db.query(func.count(Category.id)).filter(Category.is_active.is_(True)).scalar() or 0}


@router.get("/fx")
def fx_rates(db: Session = Depends(get_db)) -> List[Dict[str, Any]]:
    return [{"base": r.base, "quote": r.quote, "rate": float(r.rate), "as_of": r.as_of, "source": r.source} for r in db.query(FxRate).order_by(FxRate.quote).all()]


@router.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "version": settings.VERSION}
