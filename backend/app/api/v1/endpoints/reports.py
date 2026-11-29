from __future__ import annotations

from datetime import date
from typing import Any, Dict

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.exceptions import AppError
from app.db.database import get_db
from app.db.models import User
from app.services import analytics_service, report_service
from app.services.audit_service import record_audit

router = APIRouter()
REPORT_TYPES = ("summary", "subscriptions", "transactions", "full")
FORMATS = ("pdf", "csv", "xlsx", "json")


def _filters(period: str = Query("this_month"), start: date | None = None, end: date | None = None, status: str | None = None,
             category_id: int | None = None, subscription_id: int | None = None, payment_kind: str | None = None,
             currency: str | None = None) -> Dict[str, Any]:
    if period == "custom" and (not start or not end):
        raise AppError("Custom period requires start and end dates.", code="invalid_period")
    if start and end and start > end:
        raise AppError("Start date must be before end date.", code="invalid_period")
    return {"period": period, "start": start, "end": end, "status": status, "category_id": category_id,
            "subscription_id": subscription_id, "payment_kind": payment_kind, "currency": currency}


@router.get("/options")
def options(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return {"report_types": [{"id": t, "label": t.title()} for t in REPORT_TYPES], "formats": FORMATS,
            "periods": [{"id": p, "label": lbl} for p, lbl in [("this_month", "This month"), ("last_month", "Last month"), ("last_3_months", "Last 3 months"), ("last_6_months", "Last 6 months"),
                                                            ("this_year", "This year"), ("last_12_months", "Last 12 months"), ("all_time", "All time"), ("custom", "Custom range")]]}


@router.get("/preview")
def preview(report_type: str = Query("summary"), f: Dict[str, Any] = Depends(_filters), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """JSON dataset used by the on-screen Reports page (same data the PDF/XLSX are built from)."""
    if report_type not in REPORT_TYPES:
        raise AppError("Unknown report type.", code="invalid_report_type")
    ds = report_service.build_dataset(db, user, report_type, **f)
    ds.pop("user")
    return ds


@router.get("/download")
def download(request: Request, report_type: str = Query("summary"), format: str = Query("pdf"), f: Dict[str, Any] = Depends(_filters),
             db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if report_type not in REPORT_TYPES:
        raise AppError("Unknown report type.", code="invalid_report_type")
    if format not in FORMATS:
        raise AppError("Unsupported format. Use pdf, csv, xlsx or json.", code="invalid_format")
    ds = report_service.build_dataset(db, user, report_type, **f)
    data, media, filename = report_service.render(db, ds, format)
    record_audit(db, action="REPORT_EXPORTED", resource_type="REPORT", actor=user, request=request, metadata={"type": report_type, "format": format, **{k: str(v) for k, v in f.items() if v}})
    db.commit()
    return Response(content=data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{filename}"', "X-Report-Rows": str(len(ds["subscriptions"]))})


@router.get("/pdf")
def pdf(request: Request, report_type: str = "summary", f: Dict[str, Any] = Depends(_filters), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return download(request, report_type, "pdf", f, db, user)


@router.get("/export/{fmt}")
def export(fmt: str, request: Request, report_type: str = "subscriptions", f: Dict[str, Any] = Depends(_filters), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return download(request, report_type, fmt, f, db, user)


@router.get("/calendar.ics")
def ics(months: int = Query(12, ge=1, le=24), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    data = report_service.render_ics(db, user, months)
    return Response(content=data, media_type="text/calendar; charset=utf-8", headers={"Content-Disposition": 'attachment; filename="paypulse-renewals.ics"'})


# ------------------------------------------------------------- analytics
analytics_router = APIRouter()


@analytics_router.get("")
@analytics_router.get("/", include_in_schema=False)
@analytics_router.get("/overview", include_in_schema=False)
def analytics(period: str = "this_month", start: date | None = None, end: date | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return analytics_service.user_analytics(db, user, period, start, end)


@analytics_router.get("/smart-savings")
def savings(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return analytics_service.smart_savings(db, user)