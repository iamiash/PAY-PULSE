"""Admin audit log — filtering, facets, CSV export."""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import page_params, require_admin
from app.core.security import utcnow
from app.db.database import get_db
from app.db.models import AuditLog, User
from app.db.schemas import AuditLogOut, Page, PageParams

from ._common import _audit_out

router = APIRouter(dependencies=[Depends(require_admin)])

# ===================================================================== AUDIT
@router.get("/audit-logs", response_model=Page[AuditLogOut])
@router.get("/audit", response_model=Page[AuditLogOut], include_in_schema=False)
def audit_logs(p: PageParams = Depends(page_params), action: str | None = None, resource_type: str | None = None, actor_user_id: int | None = None, target_user_id: int | None = None,
               status_filter: str | None = Query(None, alias="status"), date_from: datetime | None = None, date_to: datetime | None = None, db: Session = Depends(get_db)):
    q = db.query(AuditLog)
    if action and action != "all":
        q = q.filter(AuditLog.action.ilike(f"%{action}%"))
    if resource_type and resource_type != "all":
        q = q.filter(AuditLog.resource_type == resource_type.upper())
    if actor_user_id:
        q = q.filter(AuditLog.actor_user_id == actor_user_id)
    if target_user_id:
        q = q.filter(AuditLog.target_user_id == target_user_id)
    if status_filter and status_filter != "all":
        q = q.filter(AuditLog.status == status_filter.upper())
    if date_from:
        q = q.filter(AuditLog.created_at >= date_from)
    if date_to:
        q = q.filter(AuditLog.created_at <= date_to)
    if p.q:
        like = f"%{p.q}%"
        q = q.outerjoin(User, AuditLog.actor_user_id == User.id).filter(or_(AuditLog.action.ilike(like), AuditLog.path.ilike(like), AuditLog.ip_address.ilike(like), AuditLog.request_id.ilike(like), User.full_name.ilike(like), User.public_id.ilike(like), AuditLog.metadata_json.ilike(like)))
    total = q.count()
    rows = q.order_by(AuditLog.created_at.desc()).offset(p.offset).limit(p.page_size).all()
    return Page[AuditLogOut].build([_audit_out(a) for a in rows], total, p.page, p.page_size)


@router.get("/audit-logs/facets")
def audit_facets(db: Session = Depends(get_db)):
    return {"actions": [a for (a,) in db.query(AuditLog.action).distinct().order_by(AuditLog.action).all()],
            "resource_types": [r for (r,) in db.query(AuditLog.resource_type).distinct().order_by(AuditLog.resource_type).all()],
            "statuses": [s for (s,) in db.query(AuditLog.status).distinct().all()]}


@router.get("/audit-logs/export.csv")
def audit_export(days: int = Query(30, le=365), db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    import csv
    import io
    rows = db.query(AuditLog).filter(AuditLog.created_at >= utcnow() - timedelta(days=days)).order_by(AuditLog.created_at.desc()).all()
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["timestamp", "request_id", "actor_id", "actor", "role", "target_id", "action", "resource_type", "resource_id", "status", "ip", "method", "path", "metadata"])
    for a in rows:
        w.writerow([a.created_at.isoformat(), a.request_id, a.actor_user_id, a.actor.public_id if a.actor else "", a.actor_role, a.target_user_id, a.action, a.resource_type, a.resource_id, a.status, a.ip_address, a.http_method, a.path, a.metadata_json])
    return Response(("\ufeff" + out.getvalue()).encode(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="paypulse-audit-{days}d.csv"'})