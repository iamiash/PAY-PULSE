"""Authenticated WebSocket channel for user-scoped domain events."""
from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.config import settings
from app.core.events import manager
from app.core.security import TokenError, decode_token, hash_token, utcnow
from app.db.database import SessionLocal
from app.db.models import RefreshSession, User
from app.db.models.user import AccountStatus
from app.services import settings_service

log = logging.getLogger("paypulse.ws")
router = APIRouter()


def _resolve(refresh_token: str | None):
    if not refresh_token:
        return None
    try:
        payload = decode_token(refresh_token, "refresh")
        user_id = int(payload["sub"])
        session_id = payload.get("sid")
    except (TokenError, KeyError, TypeError, ValueError):
        return None
    if not session_id:
        return None

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
        if not user or user.account_status not in (AccountStatus.ACTIVE, AccountStatus.PENDING_VERIFICATION):
            return None
        if (
            not user.is_admin
            and not user.email_verified
            and bool(settings_service.get(db, "auth.require_email_verification"))
        ):
            return None

        sess = db.query(RefreshSession).filter(
            RefreshSession.session_id == session_id,
            RefreshSession.user_id == user.id,
            RefreshSession.revoked_at.is_(None),
            RefreshSession.expires_at > utcnow(),
            RefreshSession.token_hash == hash_token(refresh_token),
        ).first()
        if not sess:
            return None
        return user.id, user.is_admin
    finally:
        db.close()


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    origin = ws.headers.get("origin")
    if origin and origin not in settings.cors_origins:
        await ws.close(code=4403)
        return
    refresh_token = ws.cookies.get(settings.REFRESH_COOKIE_NAME)
    resolved = await asyncio.to_thread(_resolve, refresh_token)
    if not resolved:
        await ws.close(code=4401)
        return
    user_id, is_admin = resolved
    await manager.connect(ws, user_id, is_admin)
    try:
        await ws.send_text('{"event":"connected","payload":{"admin":%s}}' % ("true" if is_admin else "false"))
        while True:
            msg = await ws.receive_text()
            if msg == "ping":
                await ws.send_text('{"event":"pong","payload":{}}')
    except WebSocketDisconnect:
        pass
    except Exception as exc:  # pragma: no cover
        log.debug("ws closed: %s", exc)
    finally:
        await manager.disconnect(ws, user_id)
