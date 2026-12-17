"""Helpers shared by more than one admin domain module."""
from __future__ import annotations

from app.core.exceptions import ForbiddenError
from app.core.security import mask_email
from app.db.models import AuditLog, SecurityEvent, User
from app.db.schemas import AuditLogOut, SecurityEventOut


def _fresh(actor: User) -> None:
    if actor.must_change_password:
        raise ForbiddenError("Change your password before performing destructive actions.", code="password_change_required")


def _sec_out(e: SecurityEvent) -> SecurityEventOut:
    o = SecurityEventOut.model_validate(e)
    if e.user:
        o.user_email_masked, o.user_public_id = mask_email(e.user.email), e.user.public_id
    return o


def _audit_out(a: AuditLog) -> AuditLogOut:
    o = AuditLogOut.model_validate(a)
    if a.actor:
        o.actor_public_id, o.actor_name = a.actor.public_id, a.actor.full_name
    if a.target:
        o.target_public_id, o.target_name = a.target.public_id, a.target.full_name
    return o