import os
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
DB_PATH = ROOT / "test_paypulse.db"
# CI provides TEST_DATABASE_URL (PostgreSQL); local runs use a throwaway SQLite file.
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
os.environ.update(
    ENVIRONMENT="test", DATABASE_URL=TEST_DATABASE_URL or f"sqlite:///{DB_PATH}", SECRET_KEY="test-secret-key-that-is-long-enough-0123456789",
    ENCRYPTION_KEY="", SUPER_ADMIN_PASSWORD="Adm1n!Secure#2026", SUPER_ADMIN_EMAIL="root@paypulse.app", SUPER_ADMIN_USER_ID="ADM-TEST01", SCHEDULER_ENABLED="false",
)
if DB_PATH.exists():
    DB_PATH.unlink()

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

USER_PW = "Str0ng!Pass2026"


def refresh_cookie_value(client):
    from app.core.config import settings

    return next(
        cookie.value
        for cookie in client.cookies.jar
        if cookie.name == settings.REFRESH_COOKIE_NAME and cookie.path == settings.API_V1_STR
    )


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c
    # Windows locks open SQLite files — release handles before deleting.
    from app.db.database import engine
    engine.dispose()
    try:
        DB_PATH.unlink(missing_ok=True)
    except PermissionError:
        pass  # leftover file is removed on the next run


@pytest.fixture(scope="session")
def user(client):
    r = client.post("/api/v1/auth/register", json={"full_name": "Test User", "email": "user@example.com", "password": USER_PW, "confirm_password": USER_PW, "accept_terms": True})
    assert r.status_code == 201, r.text
    data = r.json()
    # Platform default requires e-mail verification before login; the fixture
    # user skips the e-mail round-trip by being marked verified directly.
    from app.db.database import SessionLocal
    from app.db.models.user import User as UserModel
    db = SessionLocal()
    db.query(UserModel).filter(UserModel.email == "user@example.com").update({"email_verified": True})
    db.commit()
    db.close()
    r = client.post("/api/v1/auth/login", json={"identifier": data["user_id"], "password": USER_PW})
    assert r.status_code == 200, r.text
    tok = r.json()
    refresh_cookie = refresh_cookie_value(client)
    return {"user_id": data["user_id"], "email": "user@example.com", "headers": {"Authorization": f"Bearer {tok['access_token']}"}, "refresh": refresh_cookie, "tokens": tok}


@pytest.fixture(scope="session")
def admin(client):
    r = client.post("/api/v1/auth/admin/login", json={"identifier": "ADM-TEST01", "password": "Adm1n!Secure#2026"})
    assert r.status_code == 200, r.text
    return {"headers": {"Authorization": f"Bearer {r.json()['access_token']}"}, "tokens": r.json()}
