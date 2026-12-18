"""
Enterprise rate limiting for PAY-PULSE.

WHY THIS FILE WAS REWRITTEN
---------------------------
The previous implementation used ``slowapi``'s ``@limiter.limit(...)`` decorator.
That decorator wraps the endpoint function with ``functools.wraps``, which copies
``__name__`` / ``__doc__`` / ``__dict__`` but **not** ``__globals__``. FastAPI
resolves *string* annotations (produced by ``from __future__ import annotations``)
through the callable's ``__globals__``. Because the wrapper's globals belonged to
slowapi's module instead of the endpoint's module, every decorated endpoint lost
the ability to resolve its own Pydantic request-body model, and FastAPI silently
degraded the body into a *query* parameter:

    ROUTE /api/v1/auth/register
      body params : []          <-- empty
      query params: ['body']    <-- the model became a query param

Result: HTTP 422 on *every* register / login / refresh / reset-password request.

This implementation therefore **never wraps endpoint functions**. Limits are
attached through FastAPI's own dependency system:

    @router.post(
        "/login",
        dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.login"))],
    )
    def login(request: Request, body: LoginRequest, ...): ...

...which leaves the function object and its annotations completely untouched, so
``from __future__ import annotations`` keeps working everywhere in the codebase.

WHAT IS PRESERVED
-----------------
* ``AUTH_LIMIT`` and ``limiter`` are still exported (drop-in compatibility).
* ``RateLimitMiddleware`` still enforces the global ``RATE_LIMIT_DEFAULT``.
* Rate limiting is still automatically disabled when ``ENVIRONMENT == "test"``.
* ``X-RateLimit-Limit`` / ``X-RateLimit-Remaining`` headers still emitted.

WHAT IS NEW
-----------
* Sliding-window counters (fairer and more accurate than fixed windows).
* Pluggable storage backend via the ``RateLimitBackend`` protocol - the in-process
  backend is default, a Redis backend only has to implement ``hit()``.
* Per-route named *scopes*, so each endpoint gets an isolated bucket.
* Draft IETF ``RateLimit-Limit`` / ``RateLimit-Remaining`` / ``RateLimit-Reset``
  headers alongside the legacy ``X-RateLimit-*`` ones, plus ``Retry-After`` on 429.
* Trusted-proxy aware client IP (reuses ``app.core.middleware.client_ip``).
* Optional per-user keying so an authenticated caller is limited by identity
  rather than by shared NAT/proxy IP.
* Self-bounding memory with idle-bucket eviction - no unbounded growth.
* Runtime statistics for the admin system-health page.
"""
from __future__ import annotations

import logging
import math
import os
import re
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Any, Deque, Dict, Protocol, Tuple

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import settings
from app.core.exceptions import RateLimited
from app.core.middleware import client_ip

log = logging.getLogger("paypulse.rate_limit")

__all__ = [
    "AUTH_LIMIT",
    "InMemoryBackend",
    "RateLimitBackend",
    "RateLimitMiddleware",
    "RateLimitResult",
    "RateLimitRule",
    "RateLimiter",
    "limiter",
    "rate_limit",
]

# --------------------------------------------------------------------- parsing
_SPEC_RE = re.compile(
    r"^\s*(?P<count>\d+)\s*/\s*(?P<unit>second|sec|s|minute|min|m|hour|hr|h|day|d)\s*$",
    re.IGNORECASE,
)

_UNIT_SECONDS: Dict[str, int] = {
    "s": 1, "sec": 1, "second": 1,
    "m": 60, "min": 60, "minute": 60,
    "h": 3600, "hr": 3600, "hour": 3600,
    "d": 86400, "day": 86400,
}


@dataclass(frozen=True)
class RateLimitRule:
    """A parsed ``"<count>/<unit>"`` rate-limit specification."""

    spec: str
    limit: int
    window: int  # seconds

    @classmethod
    def parse(cls, spec: str) -> RateLimitRule:
        if not spec:
            raise ValueError("Empty rate-limit specification.")
        match = _SPEC_RE.match(spec)
        if not match:
            raise ValueError(
                f"Invalid rate-limit spec {spec!r}. Expected forms like '10/minute', '5/second', '100/hour'."
            )
        count = int(match.group("count"))
        if count <= 0:
            raise ValueError(f"Rate-limit count must be a positive integer, got {spec!r}.")
        return cls(spec=spec.strip(), limit=count, window=_UNIT_SECONDS[match.group("unit").lower()])

    def __str__(self) -> str:  # pragma: no cover - debug helper
        return self.spec


@dataclass(frozen=True)
class RateLimitResult:
    """Outcome of a single ``hit()`` against one bucket."""

    allowed: bool
    limit: int
    remaining: int
    reset_after: float  # seconds until the current window frees up capacity
    retry_after: float  # seconds the caller must wait (>= 1 when blocked)


# -------------------------------------------------------------------- backends
class RateLimitBackend(Protocol):
    """Storage contract for rate-limit counters.

    Implement this to move counters into Redis/Memcached so limits hold across
    multiple workers or replicas. The only required method is :meth:`hit`.
    """

    def hit(self, key: str, window: int, limit: int, now: float | None = None) -> RateLimitResult:
        ...


class InMemoryBackend:
    """Thread-safe sliding-window counter store (single process / single worker).

    Memory is bounded by ``max_keys``; idle buckets are evicted lazily on write
    and eagerly by :meth:`sweep`.
    """

    def __init__(self, max_keys: int = 50_000) -> None:
        self._max_keys = max(1, int(max_keys))
        self._lock = threading.Lock()
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    # -- internals -----------------------------------------------------------
    @staticmethod
    def _prune(bucket: Deque[float], cutoff: float) -> None:
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def _evict_if_needed(self, now: float) -> None:
        if len(self._hits) <= self._max_keys:
            return
        # First pass: drop buckets that already emptied out.
        for key in [k for k, v in self._hits.items() if not v]:
            self._hits.pop(key, None)
        # Second pass (still over budget): drop the coldest buckets.
        if len(self._hits) > self._max_keys:
            coldest = sorted(self._hits.items(), key=lambda kv: kv[1][-1] if kv[1] else 0.0)
            for key, _ in coldest[: max(1, len(self._hits) - self._max_keys)]:
                self._hits.pop(key, None)

    # -- public API ----------------------------------------------------------
    def hit(self, key: str, window: int, limit: int, now: float | None = None) -> RateLimitResult:
        now = time.monotonic() if now is None else now
        cutoff = now - window
        with self._lock:
            bucket = self._hits[key]
            self._prune(bucket, cutoff)

            if len(bucket) >= limit:
                # Oldest entry decides when a slot frees up.
                retry_after = max((bucket[0] + window) - now, 0.0) if bucket else float(window)
                return RateLimitResult(
                    allowed=False,
                    limit=limit,
                    remaining=0,
                    reset_after=retry_after,
                    retry_after=max(retry_after, 1.0),
                )

            bucket.append(now)
            remaining = max(limit - len(bucket), 0)
            reset_after = max((bucket[0] + window) - now, 0.0) if bucket else float(window)
            self._evict_if_needed(now)
            return RateLimitResult(
                allowed=True, limit=limit, remaining=remaining, reset_after=reset_after, retry_after=0.0
            )

    def sweep(self, max_age: float = 3600.0) -> int:
        """Drop buckets untouched for ``max_age`` seconds. Returns buckets removed."""
        now = time.monotonic()
        removed = 0
        with self._lock:
            for key in [k for k, v in self._hits.items() if not v or (now - v[-1]) > max_age]:
                self._hits.pop(key, None)
                removed += 1
        return removed

    def stats(self) -> Dict[str, int]:
        with self._lock:
            return {"buckets": len(self._hits), "tracked_hits": sum(len(v) for v in self._hits.values())}


# --------------------------------------------------------------------- service
class RateLimiter:
    """Front-end that turns HTTP requests into counter keys and 429 responses."""

    def __init__(self, backend: RateLimitBackend | None = None, enabled: bool = True) -> None:
        self.backend: RateLimitBackend = backend or InMemoryBackend()
        self.enabled = enabled
        self.total_allowed = 0
        self.total_blocked = 0
        self._lock = threading.Lock()

    # -- keys ----------------------------------------------------------------
    @staticmethod
    def client_id(request: Request) -> str:
        """Prefer the already-computed IP; fall back to a direct lookup."""
        ip = getattr(request.state, "client_ip", None) or client_ip(request)
        return ip or "unknown"

    @staticmethod
    def identity_id(request: Request) -> str | None:
        """Best-effort authenticated identity, used for identity-scoped buckets."""
        user_id = getattr(request.state, "user_id", None)
        if user_id is not None:
            return f"user:{user_id}"
        return None

    def build_key(self, request: Request, scope: str | None, per_user: bool = False) -> str:
        subject = (self.identity_id(request) if per_user else None) or self.client_id(request)
        return f"{scope or 'global'}:{subject}"

    # -- headers -------------------------------------------------------------
    @staticmethod
    def headers_for(result: RateLimitResult) -> Dict[str, str]:
        reset = str(int(math.ceil(result.reset_after)))
        headers = {
            "RateLimit-Limit": str(result.limit),
            "RateLimit-Remaining": str(result.remaining),
            "RateLimit-Reset": reset,
            # Legacy names kept for existing clients / CORS expose list.
            "X-RateLimit-Limit": str(result.limit),
            "X-RateLimit-Remaining": str(result.remaining),
            "X-RateLimit-Reset": reset,
        }
        if not result.allowed:
            headers["Retry-After"] = str(max(1, int(math.ceil(result.retry_after))))
        return headers

    @staticmethod
    def apply_headers(response: Response, result: RateLimitResult) -> None:
        for name, value in RateLimiter.headers_for(result).items():
            try:
                response.headers[name] = value
            except Exception:  # pragma: no cover - defensive: response already sent
                pass

    @staticmethod
    def remember_headers(request: Request, result: RateLimitResult) -> None:
        """Stash headers on the request so ``RateLimitMiddleware`` can merge them.

        This guarantees the headers survive even when the check raises (a 429
        built by the exception handler would otherwise drop them).
        """
        existing: Dict[str, str] = getattr(request.state, "rate_limit_headers", {}) or {}
        existing.update(RateLimiter.headers_for(result))
        request.state.rate_limit_headers = existing

    # -- core ----------------------------------------------------------------
    def check(
        self,
        request: Request,
        spec: str,
        *,
        scope: str | None = None,
        per_user: bool = False,
        response: Response | None = None,
    ) -> RateLimitResult:
        """Consume one token from the bucket identified by ``scope``.

        Raises :class:`~app.core.exceptions.RateLimited` (HTTP 429) when exhausted.
        No-op (always allowed) when the limiter is disabled, e.g. under pytest.
        """
        rule = RateLimitRule.parse(spec)

        if not self.enabled:
            open_result = RateLimitResult(
                allowed=True, limit=rule.limit, remaining=rule.limit, reset_after=float(rule.window), retry_after=0.0
            )
            self.remember_headers(request, open_result)
            if response is not None:
                self.apply_headers(response, open_result)
            return open_result

        key = self.build_key(request, scope, per_user=per_user)
        result = self.backend.hit(key, rule.window, rule.limit)

        with self._lock:
            if result.allowed:
                self.total_allowed += 1
            else:
                self.total_blocked += 1

        self.remember_headers(request, result)
        if response is not None:
            self.apply_headers(response, result)

        if not result.allowed:
            wait = max(1, int(math.ceil(result.retry_after)))
            log.warning(
                "rate limit exceeded scope=%s key=%s limit=%s/%ss retry_after=%ss",
                scope or "global", key, rule.limit, rule.window, wait,
            )
            raise RateLimited(
                f"Too many requests. You can retry in {wait} second(s).",
                code="rate_limited",
                retry_after=wait,
                headers=self.headers_for(result),
            )
        return result

    def stats(self) -> Dict[str, Any]:
        with self._lock:
            allowed, blocked = self.total_allowed, self.total_blocked
        return {
            "enabled": self.enabled,
            "default_limit": settings.RATE_LIMIT_DEFAULT,
            "auth_limit": AUTH_LIMIT,
            "allowed": allowed,
            "blocked": blocked,
        }

    # ------------------------------------------------------------------ shim
    def limit(self, spec: str, *, scope: str | None = None, per_user: bool = False):
        """DEPRECATED compatibility shim - DO NOT USE IN NEW CODE.

        The old slowapi-style ``@limiter.limit("10/minute")`` decorator was the
        root cause of the auth outage described in the module docstring: it
        wrapped endpoint functions and broke FastAPI's annotation resolution.

        This shim exists ONLY so a partially-updated checkout still imports and
        boots (instead of dying with ``AttributeError: 'RateLimiter' object has
        no attribute 'limit'``). It logs a loud warning and does **not** enforce
        anything. The global ``RATE_LIMIT_DEFAULT`` middleware still applies.

        Migrate to::

            @router.post("/login", dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.login"))])
        """
        import warnings

        message = (
            f"limiter.limit({spec!r}) is deprecated and no longer enforces a limit. "
            f'Use dependencies=[Depends(rate_limit({spec!r}, scope="..."))] instead.'
        )
        warnings.warn(message, DeprecationWarning, stacklevel=2)
        log.warning("DEPRECATED %s", message)

        def _decorator(func):
            return func

        return _decorator


# ------------------------------------------------------------------ middleware
_SKIP_DEFAULT_PREFIXES: Tuple[str, ...] = ("/health", "/static", "/docs", "/redoc", "/openapi.json", "/favicon")


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Applies the global ``RATE_LIMIT_DEFAULT`` bucket and merges per-route headers."""

    def __init__(self, app, limiter_instance: RateLimiter | None = None, spec: str | None = None) -> None:
        super().__init__(app)
        self.limiter = limiter_instance or limiter
        self.spec = spec or settings.RATE_LIMIT_DEFAULT

    async def dispatch(self, request: Request, call_next):  # type: ignore[override]
        path = request.url.path or "/"

        if self.limiter.enabled and self.spec and not path.startswith(_SKIP_DEFAULT_PREFIXES):
            try:
                # Headers are merged onto the real response after call_next().
                self.limiter.check(request, self.spec, scope="global", per_user=False)
            except RateLimited as exc:
                from fastapi.responses import JSONResponse

                body = {
                    "error": {
                        "code": "rate_limited",
                        "message": exc.message,
                        "request_id": getattr(request.state, "request_id", None),
                    }
                }
                headers = dict(getattr(exc, "headers", {}) or {})
                return JSONResponse(status_code=429, content=body, headers=headers)

        response = await call_next(request)

        merged: Dict[str, str] = getattr(request.state, "rate_limit_headers", {}) or {}
        for name, value in merged.items():
            response.headers.setdefault(name, value)
        return response


# ------------------------------------------------------------------ dependency
def rate_limit(spec: str, *, scope: str | None = None, per_user: bool = False):
    """Build a FastAPI dependency that enforces ``spec`` for a single route.

    Usage::

        @router.post("/login", dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.login"))])
        def login(...): ...

    Unlike a decorator, this never touches the endpoint function object, so
    FastAPI's annotation resolution (and therefore request-body models) keeps
    working even with ``from __future__ import annotations``.
    """

    def _dependency(request: Request, response: Response) -> None:
        effective_scope = scope if scope is not None else f"route:{request.url.path}"
        limiter.check(request, spec, scope=effective_scope, per_user=per_user, response=response)

    # NOTE: return the raw callable. Callers wrap it themselves, e.g.
    #   dependencies=[Depends(rate_limit(AUTH_LIMIT, scope="auth.login"))]
    # Returning `Depends(...)` here would produce Depends(Depends(fn)), which
    # FastAPI rejects with "A parameter-less dependency must have a callable
    # dependency".
    return _dependency


# --------------------------------------------------------------------- exports
AUTH_LIMIT: str = settings.RATE_LIMIT_AUTH
"""Stricter limit applied to authentication endpoints (``RATE_LIMIT_AUTH``)."""

limiter: RateLimiter = RateLimiter(
    backend=InMemoryBackend(max_keys=int(os.getenv("RATE_LIMIT_MAX_KEYS", "50000"))),
    enabled=settings.ENVIRONMENT != "test",
)
"""Process-wide limiter instance. Still exported for backwards compatibility."""
