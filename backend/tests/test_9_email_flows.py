"""Phase 7 e-mail flows: 6-digit signup code, accurate forgot-password, short reset window."""
from datetime import timedelta

from app.core.security import generate_opaque_token, hash_token, utcnow
from app.db.database import SessionLocal
from app.db.models import EmailToken, User
from app.db.models.user import EmailTokenPurpose
from app.services.email_service import email_service
from tests.conftest import USER_PW


def _latest_verify_payload(email: str) -> str:
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email).first()
        tok = (
            db.query(EmailToken)
            .filter(
                EmailToken.user_id == user.id,
                EmailToken.purpose == EmailTokenPurpose.EMAIL_VERIFY,
                EmailToken.used_at.is_(None),
            )
            .order_by(EmailToken.id.desc())
            .first()
        )
        return (tok.payload if tok else None) or ""
    finally:
        db.close()


def test_register_email_code_verifies_account(client):
    email = "otp-flow@example.com"
    r = client.post(
        "/api/v1/auth/register",
        json={"full_name": "OTP Flow", "email": email, "password": USER_PW, "confirm_password": USER_PW, "accept_terms": True},
    )
    assert r.status_code == 201, r.text
    code = _latest_verify_payload(email)
    assert len(code) == 6 and code.isdigit()
    wrong = "000000" if code != "000000" else "111111"
    r = client.post("/api/v1/auth/verify-email", json={"email": email, "code": wrong})
    assert r.status_code == 400, r.text
    r = client.post("/api/v1/auth/verify-email", json={"email": email, "code": code})
    assert r.status_code == 200, r.text
    # the code is single-use
    r = client.post("/api/v1/auth/verify-email", json={"email": email, "code": code})
    assert r.status_code == 400, r.text


def test_forgot_password_reports_unknown_email(client):
    # Generic response: unknown addresses must look identical to known ones.
    r = client.post("/api/v1/auth/forgot-password", json={"email": "ghost-never-registered@example.com"})
    assert r.status_code == 200, r.text
    assert "If an account exists" in r.json()["message"]


def test_forgot_password_states_three_minute_window(client):
    r = client.post("/api/v1/auth/forgot-password", json={"email": "user@example.com"})
    assert r.status_code == 200, r.text
    assert "If an account exists" in r.json()["message"]
    assert "3 minutes" in r.json()["message"]


def test_forgot_password_identical_response_for_unknown_address(client):
    known = client.post("/api/v1/auth/forgot-password", json={"email": "user@example.com"})
    unknown = client.post("/api/v1/auth/forgot-password", json={"email": "ghost-never-registered@example.com"})
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()


def test_outbox_capture_never_stores_message_body(client, user, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "SMTP_HOST", "")
    monkeypatch.setattr(settings, "SMTP_USERNAME", "")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "")
    existing_files = {path.name for path in email_service.outbox.glob("*.html")}

    r = client.post("/api/v1/auth/forgot-password", json={"email": user["email"]})
    assert r.status_code == 200, r.text
    created_files = {path.name for path in email_service.outbox.glob("*.html")} - existing_files
    assert len(created_files) == 1, "forgot-password should capture exactly one new outbox entry"

    filename = created_files.pop()
    content = (email_service.outbox / filename).read_text(encoding="utf-8")
    assert "withheld" in content
    assert "http" not in content
    meta = (email_service.outbox / (filename + ".json")).read_text(encoding="utf-8")
    assert '"template": "redacted"' in meta


def test_reset_token_expiry_window(client):
    # Seed reset tokens directly: expired ones are rejected, fresh ones work.
    r = client.post(
        "/api/v1/auth/register",
        json={"full_name": "Reset Window", "email": "reset-window@example.com", "password": USER_PW, "confirm_password": USER_PW, "accept_terms": True},
    )
    assert r.status_code == 201, r.text
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == "reset-window@example.com").first()
        raw_expired = generate_opaque_token(32)
        db.add(EmailToken(user_id=user.id, token_hash=hash_token(raw_expired), purpose=EmailTokenPurpose.PASSWORD_RESET,
                          payload=None, expires_at=utcnow() - timedelta(seconds=1), requested_ip=None))
        raw_fresh = generate_opaque_token(32)
        db.add(EmailToken(user_id=user.id, token_hash=hash_token(raw_fresh), purpose=EmailTokenPurpose.PASSWORD_RESET,
                          payload=None, expires_at=utcnow() + timedelta(minutes=3), requested_ip=None))
        db.commit()
    finally:
        db.close()
    r = client.post("/api/v1/auth/reset-password", json={"token": raw_expired, "new_password": USER_PW})
    assert r.status_code == 400, r.text
    r = client.post("/api/v1/auth/reset-password", json={"token": raw_fresh, "new_password": "BrandNew!Pass2026", "confirm_password": "BrandNew!Pass2026"})
    assert r.status_code == 200, r.text
