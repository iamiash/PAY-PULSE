from __future__ import annotations

import ipaddress
import logging
import time
import uuid
from typing import Callable

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import settings

log = logging.getLogger("paypulse.http")


def client_ip(request: Request) -> str:
    """Return a client address without trusting spoofable forwarding headers.

    Forwarding headers are honored only when the immediate peer belongs to an
    explicitly configured trusted proxy network. Walk X-Forwarded-For from
    right to left so trusted proxy hops are skipped before selecting the client.
    """
    peer = request.client.host if request.client else "0.0.0.0"
    try:
        peer_ip = ipaddress.ip_address(peer)
    except ValueError:
        return peer

    trusted_networks = settings.trusted_proxy_networks
    if not any(peer_ip in network for network in trusted_networks):
        return str(peer_ip)

    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        try:
            chain = [ipaddress.ip_address(value.strip()) for value in forwarded.split(",")]
        except ValueError:
            return str(peer_ip)
        chain.append(peer_ip)
        for address in reversed(chain):
            if not any(address in network for network in trusted_networks):
                return str(address)
        return str(chain[0])

    real = request.headers.get("x-real-ip")
    if real:
        try:
            return str(ipaddress.ip_address(real.strip()))
        except ValueError:
            return str(peer_ip)
    return str(peer_ip)


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Request-ID correlation, timing, structured access log."""

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex
        request.state.request_id = rid
        request.state.client_ip = client_ip(request)
        start = time.perf_counter()
        response = await call_next(request)
        duration = (time.perf_counter() - start) * 1000
        response.headers["X-Request-ID"] = rid
        response.headers["X-Response-Time"] = f"{duration:.1f}ms"
        if not request.url.path.startswith(("/health", "/static")):
            log.info(
                "request",
                extra={
                    "request_id": rid,
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "duration_ms": round(duration, 1),
                    "ip": request.state.client_ip,
                },
            )
        return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        response = await call_next(request)
        h = response.headers
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("X-Frame-Options", "DENY")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        h.setdefault("Cross-Origin-Opener-Policy", "same-origin")
        if request.url.path.startswith("/docs") or request.url.path.startswith("/redoc"):
            return response  # swagger needs inline scripts
        h.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; "
            "script-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'",
        )
        if settings.is_production:
            h.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload")
        return response
