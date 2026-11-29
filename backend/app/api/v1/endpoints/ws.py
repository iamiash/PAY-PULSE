"""WebSocket realtime channel: /api/v1/ws?token=<access token>. Pushes DomainEvents to the owner; admins also receive admin_only events."""
from __future__ import annotations

import asyncio
import logging

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from app.core.events import manager
from app.core.security import TokenError, decode_token, utcnow
from app.db.database import SessionLocal
from app.db.models import RefreshSession, User
from app.db.models.user import AccountStatus

log = logging.getLogger("paypulse.ws")
router = APIRouter()


def _resolve(token: str):
    try:
        payload = decode_token(token, "access")
    except TokenError:
        return None
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == int(payload["sub"]), User.deleted_at.is_(None)).first()
        if not user or user.account_status not in (AccountStatus.ACTIVE, AccountStatus.PENDING_VERIFICATION):
            return None
        sid = payload.get("sid")
        if sid:
            sess = db.query(RefreshSession).filter(RefreshSession.session_id == sid, RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > utcnow()).first()
            if not sess:
                return None
        return user.id, user.is_admin
    finally:
        db.close()


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, token: str = Query(...)):
    resolved = await asyncio.to_thread(_resolve, token)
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
