"""Admin system — health probe, job runner, websocket stats."""
from __future__ import annotations

import os
import shutil
import time
from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.api.deps import require_admin, require_super_admin
from app.core.config import settings
from app.core.events import manager
from app.core.exceptions import AppError
from app.core.security import utcnow
from app.db.database import get_db
from app.db.models import AuditLog, User
from app.db.schemas import Message, SystemHealth
from app.services import settings_service
from app.services.audit_service import record_audit
from app.services.email_service import email_service

router = APIRouter(dependencies=[Depends(require_admin)])
_START = time.time()

# ==================================================================== HEALTH
@router.get("/health", response_model=SystemHealth)
@router.get("/system/health", response_model=SystemHealth, include_in_schema=False)
def health(db: Session = Depends(get_db)):
    from app.services.scheduler import scheduler_status
    t0 = time.perf_counter()
    db.execute(text("SELECT 1"))
    latency = round((time.perf_counter() - t0) * 1000, 2)
    db_url = settings.DATABASE_URL
    db_kind = "sqlite" if db_url.startswith("sqlite") else db_url.split(":")[0]
    size = None
    if db_kind == "sqlite":
        path = db_url.replace("sqlite:///", "")
        size = os.path.getsize(path) if os.path.exists(path) else None
    du = shutil.disk_usage(settings.UPLOAD_DIR if os.path.isdir(settings.UPLOAD_DIR) else ".")
    errors = db.query(func.count(AuditLog.id)).filter(AuditLog.status == "FAILURE", AuditLog.created_at >= utcnow() - timedelta(hours=1)).scalar() or 0
    tables = {t: db.execute(text(f"SELECT COUNT(*) FROM {t}")).scalar() for t in ("users", "subscriptions", "payment_methods", "notifications", "audit_logs", "security_events")}
    return SystemHealth(status="ok" if latency < 500 else "degraded", version=settings.VERSION, environment=settings.ENVIRONMENT, uptime_seconds=round(time.time() - _START, 1),
                        database={"kind": db_kind, "latency_ms": latency, "size_bytes": size, "tables": tables}, scheduler=scheduler_status(), websocket=manager.stats(),
                        email={"configured": settings.email_configured, "mode": "smtp" if settings.email_configured else "outbox", "enabled": bool(settings_service.get(db, "email.enabled"))},
                        storage={"upload_dir": settings.UPLOAD_DIR, "free_gb": round(du.free / 1e9, 2), "total_gb": round(du.total / 1e9, 2)}, errors_last_hour=errors, checked_at=utcnow())


@router.post("/system/run-job/{job_id}", response_model=Message, dependencies=[Depends(require_super_admin)])
def run_job(job_id: str, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    from app.services.scheduler import run_job_now
    result = run_job_now(job_id)
    record_audit(db, action="SYSTEM_JOB_RUN", resource_type="SYSTEM", actor=actor, resource_id=job_id, request=request, metadata={"result": str(result)[:500]})
    db.commit()
    return Message(message=f"Job '{job_id}' executed: {result}")


@router.get("/system/websocket")
def ws_stats():
    return manager.stats()


# ==================================================================== OUTBOX
@router.get("/system/outbox", dependencies=[Depends(require_super_admin)])
def outbox_list(limit: int = 30):
    """E-mails captured on disk while SMTP is unconfigured (or as delivery fallback)."""
    return {"items": email_service.list_outbox(limit=min(max(limit, 1), 100))}


@router.get("/system/outbox/{name}", dependencies=[Depends(require_super_admin)])
def outbox_read(name: str):
    if "/" in name or "\\" in name or ".." in name or not name.endswith(".html"):
        raise AppError("Invalid outbox file name.", code="invalid_name", status_code=400)
    html = email_service.read_outbox(name)
    if html is None:
        raise AppError("Outbox item not found.", code="not_found", status_code=404)
    return {"name": name, "html": html}