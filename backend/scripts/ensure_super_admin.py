from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import app.db.models  # noqa: F401
from app.core.config import settings
from app.core.security import get_password_hash, utcnow, validate_password_strength
from app.db.base import Base
from app.db.database import SessionLocal, engine
from app.db.models import User
from app.db.models.user import AccountStatus, UserRole
from app.services.auth_service import ensure_preferences
from app.services.seed_service import run_seed


def main() -> None:
    parser = argparse.ArgumentParser(description="Create or repair PAY-PULSE local super admin")
    parser.add_argument("--user-id", default=settings.SUPER_ADMIN_USER_ID or "ADM-ROOT01")
    parser.add_argument("--email", default=settings.SUPER_ADMIN_EMAIL or "admin@paypulse.app")
    parser.add_argument("--name", default=settings.SUPER_ADMIN_NAME or "PAY-PULSE Super Admin")
    parser.add_argument("--password", default=settings.SUPER_ADMIN_PASSWORD or "PayPulse@Admin2026")
    args = parser.parse_args()

    ok, msg = validate_password_strength(args.password)
    if not ok:
        raise SystemExit(f"Password rejected by backend policy: {msg}")

    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        try:
            seed_result = run_seed(db)
            print(f"seed_result={seed_result}")
        except Exception as exc:
            db.rollback()
            print(f"seed warning: {exc}")

        email = args.email.strip().lower()

        user = (
            db.query(User)
            .filter((User.public_id == args.user_id) | (User.email == email))
            .first()
        )

        if user:
            print(
                f"found_existing_user id={user.id} "
                f"public_id={user.public_id} email={user.email} role={user.role}"
            )

            user.public_id = args.user_id
            user.email = email
            user.full_name = args.name
            user.hashed_password = get_password_hash(args.password)
            user.role = UserRole.SUPER_ADMIN
            user.account_status = AccountStatus.ACTIVE
            user.email_verified = True
            user.email_verified_at = user.email_verified_at or utcnow()
            user.must_change_password = False
            user.failed_login_attempts = 0
            user.locked_until = None
            user.deleted_at = None
            user.password_changed_at = utcnow()
        else:
            user = User(
                public_id=args.user_id,
                full_name=args.name,
                email=email,
                hashed_password=get_password_hash(args.password),
                role=UserRole.SUPER_ADMIN,
                account_status=AccountStatus.ACTIVE,
                email_verified=True,
                email_verified_at=utcnow(),
                must_change_password=False,
                failed_login_attempts=0,
                locked_until=None,
                password_changed_at=utcnow(),
                country=settings.DEFAULT_COUNTRY,
            )
            db.add(user)
            db.flush()
            print(
                f"created_super_admin id={user.id} "
                f"public_id={user.public_id} email={user.email}"
            )

        ensure_preferences(db, user)
        db.commit()

        print("SUPER_ADMIN_READY")
        print(f"LOGIN_USER_ID={args.user_id}")
        print(f"LOGIN_EMAIL={email}")
        print(f"LOGIN_PASSWORD={args.password}")

    finally:
        db.close()


if __name__ == "__main__":
    main()