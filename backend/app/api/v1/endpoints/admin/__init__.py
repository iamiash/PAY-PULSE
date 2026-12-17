"""Admin API — domain routers composed in canonical route order."""
from fastapi import APIRouter

from . import (
    audit,
    broadcasts,
    categories,
    dashboard,
    security,
    settings,
    subscriptions,
    system,
    users,
    wallet,
)

router = APIRouter()
for _module in (dashboard, users, subscriptions, categories, wallet, security, audit, settings, broadcasts, system):
    router.include_router(_module.router)