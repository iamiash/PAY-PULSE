
"""PayPulse API — application factory."""
from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

import app.db.models  # noqa: F401  (register all tables)
from app.api.v1.router import api_router
from app.core.config import settings
from app.core.events import manager
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware, SecurityHeadersMiddleware
from app.core.rate_limit import RateLimitMiddleware, limiter
from app.db.base import Base
from app.db.database import SessionLocal, engine
from app.services.scheduler import start_scheduler, stop_scheduler
from app.services.seed_service import run_seed

log = logging.getLogger("paypulse")


def _init_db() -> None:
    """Create schema. In production Alembic owns migrations; create_all is a safe no-op for existing tables."""
    Base.metadata.create_all(bind=engine)


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    manager.loop = asyncio.get_running_loop()
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    os.makedirs(settings.EMAIL_OUTBOX_DIR, exist_ok=True)
    _init_db()
    db = SessionLocal()
    try:
        result = run_seed(db)
        log.info("bootstrap: %s", result)
    finally:
        db.close()
    if settings.ENVIRONMENT != "test":
        start_scheduler()
    log.info("%s v%s ready (%s)", settings.PROJECT_NAME, settings.VERSION, settings.ENVIRONMENT)
    yield
    stop_scheduler()


def create_app() -> FastAPI:
    app = FastAPI(
        title=f"{settings.PROJECT_NAME} API", version=settings.VERSION, lifespan=lifespan,
        docs_url="/docs" if not settings.is_production or settings.DEBUG else None,
        redoc_url="/redoc" if not settings.is_production or settings.DEBUG else None,
        openapi_url="/openapi.json" if not settings.is_production or settings.DEBUG else None,
        swagger_ui_parameters={"persistAuthorization": True},
    )
    app.state.limiter = limiter  # kept for introspection / admin health endpoint
    register_exception_handlers(app)

    # middleware order: outermost first ? CORS must wrap everything so error responses carry CORS headers
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(
        CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allow_headers=["*"],
        expose_headers=[
            "X-Request-ID",
            "X-Response-Time",
            "Content-Disposition",
            "X-Report-Rows",
            "X-RateLimit-Limit",
            "X-RateLimit-Remaining",
            "X-RateLimit-Reset",
            "RateLimit-Limit",
            "RateLimit-Remaining",
            "RateLimit-Reset",
            "Retry-After",
        ],
    )

    app.include_router(api_router, prefix=settings.API_V1_STR)
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    app.mount("/static/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

    @app.get("/health", tags=["Health"], include_in_schema=False)
    def health():
        return {"status": "ok", "service": settings.PROJECT_NAME, "version": settings.VERSION}

    @app.get("/", include_in_schema=False)
    def root():
        return {"service": settings.PROJECT_NAME, "version": settings.VERSION, "docs": "/docs", "api": settings.API_V1_STR}

    return app


app = create_app()



