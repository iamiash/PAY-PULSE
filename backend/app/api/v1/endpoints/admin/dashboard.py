"""Admin dashboard — platform metrics, charts, activity feed, analytics."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db.database import get_db
from app.db.models import AuditLog
from app.db.schemas import AdminAnalytics, AdminDashboardCharts, AdminDashboardMetrics
from app.services import analytics_service

from ._common import _audit_out

router = APIRouter(dependencies=[Depends(require_admin)])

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