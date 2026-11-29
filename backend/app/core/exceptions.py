
"""
Typed error envelope. Clients ALWAYS receive:
{ "error": { "code": "...", "message": "...", "details": [...]?, "request_id": "..." } }
Internal exception text never reaches the client.
"""
from __future__ import annotations

import logging
from typing import Any, List

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.security import DecryptionError, TokenError

log = logging.getLogger("paypulse.errors")


class AppError(Exception):
    status_code: int = status.HTTP_400_BAD_REQUEST
    code: str = "bad_request"

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        status_code: int | None = None,
        details: Any = None,
        headers: dict | None = None,
    ):
        super().__init__(message)
        self.message = message
        if code:
            self.code = code
        if status_code:
            self.status_code = status_code
        self.details = details
        self.headers = dict(headers) if headers else None


class NotFoundError(AppError):
    status_code = status.HTTP_404_NOT_FOUND
    code = "not_found"


class ConflictError(AppError):
    status_code = status.HTTP_409_CONFLICT
    code = "conflict"


class ForbiddenError(AppError):
    status_code = status.HTTP_403_FORBIDDEN
    code = "forbidden"


class UnauthorizedError(AppError):
    status_code = status.HTTP_401_UNAUTHORIZED
    code = "unauthorized"


class ValidationFailed(AppError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "validation_error"


class RateLimited(AppError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    code = "rate_limited"

    def __init__(
        self,
        message: str = "Too many requests. Please slow down and try again shortly.",
        *,
        code: str | None = None,
        status_code: int | None = None,
        details: Any = None,
        headers: dict | None = None,
        retry_after: int | None = None,
    ):
        super().__init__(message, code=code, status_code=status_code, details=details, headers=headers)
        self.retry_after = retry_after
        if retry_after is not None and self.headers is not None:
            self.headers.setdefault("Retry-After", str(max(1, int(retry_after))))


def _envelope(
    request: Request, code: str, message: str, status_code: int, details: Any = None, headers: dict | None = None
) -> JSONResponse:
    body = {"error": {"code": code, "message": message, "request_id": getattr(request.state, "request_id", None)}}
    if details is not None:
        body["error"]["details"] = details
    merged: dict = {}
    if status_code == 401:
        merged["WWW-Authenticate"] = "Bearer"
    if headers:
        merged.update(headers)
    return JSONResponse(status_code=status_code, content=body, headers=merged or None)


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError):
        headers = dict(getattr(exc, "headers", None) or {})
        # Merge any rate-limit headers captured earlier in the request lifecycle
        # (they are stashed on request.state by app.core.rate_limit).
        headers.update(getattr(request.state, "rate_limit_headers", None) or {})
        return _envelope(request, exc.code, exc.message, exc.status_code, exc.details, headers or None)

    @app.exception_handler(TokenError)
    async def _token_error(request: Request, exc: TokenError):
        return _envelope(request, exc.code, exc.message, status.HTTP_401_UNAUTHORIZED)

    @app.exception_handler(DecryptionError)
    async def _decrypt_error(request: Request, exc: DecryptionError):
        log.error("Decryption failure (key mismatch?) request_id=%s", getattr(request.state, "request_id", None))
        return _envelope(
            request, "decryption_failed", "Stored payment data could not be read. Contact support.", status.HTTP_500_INTERNAL_SERVER_ERROR
        )

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        details: List[dict] = []
        for err in exc.errors():
            loc = [str(p) for p in err.get("loc", []) if p not in ("body", "query", "path")]
            details.append({"field": ".".join(loc) or "body", "message": err.get("msg", "Invalid value")})
        msg = details[0]["message"] if len(details) == 1 else "Please correct the highlighted fields."
        return _envelope(request, "validation_error", msg, status.HTTP_422_UNPROCESSABLE_CONTENT, details)

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        code_map = {401: "unauthorized", 403: "forbidden", 404: "not_found", 405: "method_not_allowed", 429: "rate_limited"}
        detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
        return _envelope(request, code_map.get(exc.status_code, "http_error"), detail, exc.status_code)

    @app.exception_handler(IntegrityError)
    async def _integrity(request: Request, exc: IntegrityError):
        log.warning("IntegrityError request_id=%s: %s", getattr(request.state, "request_id", None), str(exc.orig)[:200])
        return _envelope(request, "conflict", "That record conflicts with existing data.", status.HTTP_409_CONFLICT)

    @app.exception_handler(SQLAlchemyError)
    async def _sqla(request: Request, exc: SQLAlchemyError):
        log.exception("Database error request_id=%s", getattr(request.state, "request_id", None))
        return _envelope(request, "database_error", "A database error occurred.", status.HTTP_500_INTERNAL_SERVER_ERROR)

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        log.exception("Unhandled error request_id=%s", getattr(request.state, "request_id", None))
        return _envelope(request, "internal_error", "Something went wrong on our side.", status.HTTP_500_INTERNAL_SERVER_ERROR)



