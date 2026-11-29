from __future__ import annotations

from datetime import datetime
from typing import Dict

from pydantic import BaseModel

from app.db.schemas.common import ORMModel


class NotificationOut(ORMModel):
    id: int
    subscription_id: int | None = None
    category: str
    priority: str
    title: str
    message: str
    action_url: str | None = None
    is_read: bool
    read_at: datetime | None = None
    created_at: datetime


class UnreadSummary(BaseModel):
    total_unread: int
    by_category: Dict[str, int]
    latest: NotificationOut | None = None
