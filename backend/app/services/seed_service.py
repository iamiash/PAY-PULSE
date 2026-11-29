"""First-run bootstrap: system categories, currencies, settings, super-admin from env. Configuration only — never demo data."""
from __future__ import annotations

import logging
from typing import Dict, List

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_password_hash, utcnow
from app.db.models import Category, Currency, FxRate, User
from app.db.models.user import AccountStatus, UserRole
from app.services import settings_service
from app.services.auth_service import ensure_preferences

log = logging.getLogger("paypulse.seed")

SYSTEM_CATEGORIES: List[Dict] = [
    {"name": "Streaming", "slug": "streaming", "icon": "play", "color_hex": "#EF4444", "description": "Video & TV services"},
    {"name": "Music", "slug": "music", "icon": "music", "color_hex": "#EC4899", "description": "Music & podcasts"},
    {"name": "Productivity", "slug": "productivity", "icon": "zap", "color_hex": "#6366F1", "description": "Work & office tools"},
    {"name": "Cloud Storage", "slug": "cloud-storage", "icon": "cloud", "color_hex": "#0EA5E9", "description": "Backup & file sync"},
    {"name": "AI Tools", "slug": "ai-tools", "icon": "sparkles", "color_hex": "#8B5CF6", "description": "Assistants & generative AI"},
    {"name": "Developer", "slug": "developer", "icon": "code", "color_hex": "#14B8A6", "description": "Hosting, APIs, dev tools"},
    {"name": "Gaming", "slug": "gaming", "icon": "gamepad", "color_hex": "#F97316", "description": "Games & platforms"},
    {"name": "Education", "slug": "education", "icon": "book", "color_hex": "#22C55E", "description": "Courses & learning"},
    {"name": "News", "slug": "news", "icon": "newspaper", "color_hex": "#64748B", "description": "Newspapers & magazines"},
    {"name": "Health & Fitness", "slug": "health-fitness", "icon": "heart", "color_hex": "#F43F5E", "description": "Gym, wellness, apps"},
    {"name": "Finance", "slug": "finance", "icon": "wallet", "color_hex": "#10B981", "description": "Banking & investing tools"},
    {"name": "Utilities", "slug": "utilities", "icon": "plug", "color_hex": "#F59E0B", "description": "Internet, mobile, bills"},
    {"name": "Security", "slug": "security", "icon": "shield", "color_hex": "#3B82F6", "description": "VPN, password managers"},
    {"name": "Shopping", "slug": "shopping", "icon": "bag", "color_hex": "#D946EF", "description": "Memberships & delivery"},
    {"name": "Other", "slug": "other", "icon": "layers", "color_hex": "#94A3B8", "description": "Everything else"},
]

CURRENCIES = [("BDT", "Bangladeshi Taka", "৳", 2), ("USD", "US Dollar", "$", 2), ("EUR", "Euro", "€", 2), ("GBP", "British Pound", "£", 2), ("INR", "Indian Rupee", "₹", 2),
              ("JPY", "Japanese Yen", "¥", 0), ("AUD", "Australian Dollar", "A$", 2), ("CAD", "Canadian Dollar", "C$", 2), ("SGD", "Singapore Dollar", "S$", 2), ("MYR", "Malaysian Ringgit", "RM", 2),
              ("AED", "UAE Dirham", "د.إ", 2), ("SAR", "Saudi Riyal", "﷼", 2), ("CNY", "Chinese Yuan", "¥", 2), ("PKR", "Pakistani Rupee", "₨", 2)]

# Reference FX (quote per 1 BDT pivot) — admin can update via settings/fx endpoint; used only for cross-currency totals.
FX_BOOTSTRAP = {"USD": 0.0082, "EUR": 0.0075, "GBP": 0.0064, "INR": 0.72, "JPY": 1.28, "AUD": 0.0125, "CAD": 0.0113, "SGD": 0.0110, "MYR": 0.036, "AED": 0.030, "SAR": 0.031, "CNY": 0.059, "PKR": 2.30}


def seed_categories(db: Session) -> int:
    existing = {c.slug for c in db.query(Category.slug).all()}
    n = 0
    for i, c in enumerate(SYSTEM_CATEGORIES):
        if c["slug"] in existing:
            continue
        db.add(Category(**c, is_active=True, is_system=True, sort_order=i))
        n += 1
    return n


def seed_currencies(db: Session) -> int:
    existing = {c.code for c in db.query(Currency.code).all()}
    n = 0
    for code, name, symbol, dec in CURRENCIES:
        if code not in existing:
            db.add(Currency(code=code, name=name, symbol=symbol, decimals=dec, is_active=True))
            n += 1
    if db.query(FxRate).count() == 0:
        now = utcnow()
        for quote, rate in FX_BOOTSTRAP.items():
            db.add(FxRate(base="BDT", quote=quote, rate=rate, as_of=now, source="bootstrap"))
    return n


def seed_super_admin(db: Session) -> bool:
    """Creates the super-admin exactly once, from environment. Never resets an existing password."""
    if db.query(User.id).filter(User.role == UserRole.SUPER_ADMIN).first():
        return False
    if not settings.SUPER_ADMIN_PASSWORD:
        log.warning("SUPER_ADMIN_PASSWORD not set — no super-admin created. Set it in .env and restart.")
        return False
    email = settings.SUPER_ADMIN_EMAIL.lower()
    if db.query(User.id).filter((User.email == email) | (User.public_id == settings.SUPER_ADMIN_USER_ID)).first():
        log.warning("super-admin email/user_id already taken by a non-super-admin; skipping")
        return False
    u = User(public_id=settings.SUPER_ADMIN_USER_ID, full_name=settings.SUPER_ADMIN_NAME, email=email, hashed_password=get_password_hash(settings.SUPER_ADMIN_PASSWORD),
             role=UserRole.SUPER_ADMIN, account_status=AccountStatus.ACTIVE, email_verified=True, email_verified_at=utcnow(), password_changed_at=utcnow(),
             must_change_password=settings.is_production, country=settings.DEFAULT_COUNTRY)
    db.add(u)
    db.flush()
    ensure_preferences(db, u)
    log.info("super-admin created: %s (%s)", u.public_id, u.email)
    return True


def run_seed(db: Session) -> Dict[str, int]:
    result = {"settings": settings_service.ensure_defaults(db), "categories": seed_categories(db), "currencies": seed_currencies(db)}
    db.flush()
    result["super_admin"] = int(seed_super_admin(db))
    db.commit()
    return result
