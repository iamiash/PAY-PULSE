"""
In-process domain event bus → WebSocket fan-out.

Every service mutation publishes an event:   publish("subscription.updated", user_id=…, payload={…})
The WebSocket manager delivers it to (a) the affected user's sockets, (b) all admin sockets.
The frontend maps event names → React-Query keys to invalidate, so every dependent screen refreshes.
"""
from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Dict, List, Set

from fastapi import WebSocket

log = logging.getLogger("paypulse.events")


@dataclass
class DomainEvent:
    name: str  # dot.notation e.g. "subscription.created"
    user_id: int | None = None  # affected user (None = platform-wide)
    payload: Dict[str, Any] = field(default_factory=dict)
    actor_user_id: int | None = None
    admin_only: bool = False
    ts: str = field(default_factory=lambda: datetime.now(UTC).isoformat())

    def to_json(self) -> str:
        return json.dumps(
            {"event": self.name, "user_id": self.user_id, "actor_user_id": self.actor_user_id, "payload": self.payload, "ts": self.ts},
            default=str,
        )


class ConnectionManager:
    def __init__(self) -> None:
        self._user_sockets: Dict[int, Set[WebSocket]] = {}
        self._admin_sockets: Set[WebSocket] = set()
        self._lock = asyncio.Lock()
        self.loop: asyncio.AbstractEventLoop | None = None
        self.delivered = 0

    # ---- lifecycle
    async def connect(self, ws: WebSocket, user_id: int, is_admin: bool) -> None:
        await ws.accept()
        async with self._lock:
            self._user_sockets.setdefault(user_id, set()).add(ws)
            if is_admin:
                self._admin_sockets.add(ws)
        if self.loop is None:
            self.loop = asyncio.get_running_loop()

    async def disconnect(self, ws: WebSocket, user_id: int) -> None:
        async with self._lock:
            self._user_sockets.get(user_id, set()).discard(ws)
            if user_id in self._user_sockets and not self._user_sockets[user_id]:
                del self._user_sockets[user_id]
            self._admin_sockets.discard(ws)

    # ---- stats (admin health page)
    def stats(self) -> Dict[str, int]:
        return {
            "connected_users": len(self._user_sockets),
            "connections": sum(len(s) for s in self._user_sockets.values()),
            "admin_connections": len(self._admin_sockets),
            "events_delivered": self.delivered,
        }

    # ---- delivery
    async def _send(self, sockets: List[WebSocket], text: str) -> None:
        dead: List[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_text(text)
                self.delivered += 1
            except Exception:
                dead.append(ws)
        for ws in dead:
            for uid, s in list(self._user_sockets.items()):
                s.discard(ws)
                if not s:
                    self._user_sockets.pop(uid, None)
            self._admin_sockets.discard(ws)

    async def broadcast_event(self, ev: DomainEvent) -> None:
        text = ev.to_json()
        targets: Set[WebSocket] = set(self._admin_sockets)
        if not ev.admin_only and ev.user_id is not None:
            targets |= self._user_sockets.get(ev.user_id, set())
        if ev.user_id is None and not ev.admin_only:  # platform-wide
            for s in self._user_sockets.values():
                targets |= s
        if targets:
            await self._send(list(targets), text)

    async def send_to_user(self, user_id: int, ev: DomainEvent) -> None:
        sockets = list(self._user_sockets.get(user_id, set()))
        if sockets:
            await self._send(sockets, ev.to_json())

    async def force_disconnect_user(self, user_id: int, reason: str = "session_revoked") -> None:
        sockets = list(self._user_sockets.get(user_id, set()))
        for ws in sockets:
            try:
                await ws.send_text(json.dumps({"event": "auth.revoked", "payload": {"reason": reason}}))
                await ws.close(code=4001)
            except Exception:
                pass
        self._user_sockets.pop(user_id, None)


manager = ConnectionManager()


def publish(name: str, *, user_id: int | None = None, payload: Dict[str, Any] | None = None,
            actor_user_id: int | None = None, admin_only: bool = False) -> None:
    """Thread-safe publish from sync service code (endpoints run in threadpool)."""
    ev = DomainEvent(name=name, user_id=user_id, payload=payload or {}, actor_user_id=actor_user_id, admin_only=admin_only)
    loop = manager.loop
    if loop is None or loop.is_closed():
        log.debug("event dropped (no loop yet): %s", name)
        return
    try:
        asyncio.run_coroutine_threadsafe(manager.broadcast_event(ev), loop)
    except RuntimeError:  # pragma: no cover
        log.debug("event dropped: %s", name)


def force_logout(user_id: int, reason: str = "session_revoked") -> None:
    loop = manager.loop
    if loop and not loop.is_closed():
        asyncio.run_coroutine_threadsafe(manager.force_disconnect_user(user_id, reason), loop)
