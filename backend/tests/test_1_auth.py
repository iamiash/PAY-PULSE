from tests.conftest import USER_PW


def test_public_settings_no_auth(client):
    r = client.get("/api/v1/public/settings")
    assert r.status_code == 200
    assert r.json()["platform.default_currency"] == "BDT"


def test_register_rejects_weak_password(client):
    r = client.post("/api/v1/auth/register", json={"full_name": "Weak", "email": "weak@example.com", "password": "password", "confirm_password": "password", "accept_terms": True})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"


def test_register_rejects_password_over_bcrypt_byte_limit(client):
    long_pw = "a" * 73
    r = client.post("/api/v1/auth/register", json={"full_name": "Long PW", "email": "longpw@example.com", "password": long_pw, "confirm_password": long_pw, "accept_terms": True})
    assert r.status_code == 422, r.text


def test_email_verification_gate_blocks_pending_users(client, admin):
    # Register a fresh, never-verified account while the platform default
    # (verification required) is active: login must be refused until confirmed.
    r = client.post("/api/v1/auth/register", json={"full_name": "Pending Gate", "email": "pending-gate@example.com", "password": USER_PW, "confirm_password": USER_PW, "accept_terms": True})
    assert r.status_code == 201, r.text
    r2 = client.post("/api/v1/auth/login", json={"identifier": "pending-gate@example.com", "password": USER_PW})
    assert r2.status_code == 403, r2.text
    assert r2.json()["error"]["code"] == "email_unverified"


def test_register_duplicate_email_conflict(client, user):
    r = client.post("/api/v1/auth/register", json={"full_name": "Dup", "email": user["email"], "password": USER_PW, "confirm_password": USER_PW, "accept_terms": True})
    assert r.status_code in (409, 422)


def test_login_by_email_and_user_id(client, user):
    for ident in (user["email"], user["user_id"], user["user_id"].lower()):
        r = client.post("/api/v1/auth/login", json={"identifier": ident, "password": USER_PW})
        assert r.status_code == 200, (ident, r.text)
        assert r.json()["access_token"]


def test_login_wrong_password_generic_error(client, user):
    r = client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": "nope-Wrong1!"})
    assert r.status_code == 401
    body = r.json()["error"]
    assert "request_id" in body and "Traceback" not in r.text


def test_user_cannot_use_admin_login(client, user):
    r = client.post("/api/v1/auth/admin/login", json={"identifier": user["email"], "password": USER_PW})
    assert r.status_code in (401, 403)


def test_refresh_rotates_and_detects_reuse(client, user):
    refresh = user["refresh"]
    r1 = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert r1.status_code == 200, r1.text
    new_refresh = r1.json()["refresh_token"]
    assert new_refresh != refresh
    # replaying the old one must fail (rotation) and revoke the family
    r2 = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert r2.status_code == 401
    r3 = client.post("/api/v1/auth/refresh", json={"refresh_token": new_refresh})
    assert r3.status_code == 401  # family revoked after reuse
    # re-login for the rest of the suite
    r = client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": USER_PW})
    user["headers"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    user["refresh"] = r.json()["refresh_token"]


def test_me_requires_token(client):
    assert client.get("/api/v1/auth/me").status_code == 401


def test_websocket_requires_refresh_cookie_and_rejects_query_token(client, user):
    import pytest
    from fastapi import WebSocketDisconnect

    from app.core.config import settings

    client.cookies.clear()
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect("/api/v1/ws?token=ignored"):
            pass
    assert exc.value.code == 4401

    client.cookies.set(settings.REFRESH_COOKIE_NAME, user["refresh"], path=settings.API_V1_STR)
    from app.api.v1.endpoints.ws import _resolve
    assert _resolve(user["refresh"]) is not None

    from app.db.database import SessionLocal
    from app.db.models import User as UserModel

    db = SessionLocal()
    try:
        db.query(UserModel).filter(UserModel.email == user["email"]).update({"email_verified": False})
        db.commit()
        assert _resolve(user["refresh"]) is None
        db.query(UserModel).filter(UserModel.email == user["email"]).update({"email_verified": True})
        db.commit()
    finally:
        db.close()

    with client.websocket_connect("/api/v1/ws") as websocket:
        assert '"event":"connected"' in websocket.receive_text()


def test_sessions_list_and_logout(client, user):
    r = client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": USER_PW})
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/v1/auth/sessions", headers=h).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=h, json={"refresh_token": r.json()["refresh_token"]}).status_code == 200
    assert client.get("/api/v1/auth/me", headers=h).status_code == 401


def test_password_strength_endpoint(client):
    r = client.post("/api/v1/auth/password-strength", json={"password": "Tr0ub4dor&3xyz"})
    assert r.status_code == 200 and "score" in r.json()


def test_no_reset_backdoor(client, user):
    r = client.post("/api/v1/auth/reset-password", json={"token": "RESET-PAYPULSE-2026", "new_password": USER_PW, "confirm_password": USER_PW})
    assert r.status_code in (400, 401, 404, 422)
