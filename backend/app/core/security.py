"""
Security primitives: password hashing & policy, JWT access/refresh tokens,
Fernet encryption with key rotation (MultiFernet), TOTP for admin MFA,
opaque token hashing for e-mail / reset links.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Dict, Tuple

import bcrypt
import jwt
import pyotp
from cryptography.fernet import Fernet, InvalidToken, MultiFernet

from app.core.config import settings


def utcnow() -> datetime:
    return datetime.now(UTC)


# ============================================================== passwords
_PASSWORD_RULES = [
    (re.compile(r"[a-z]"), "a lowercase letter"),
    (re.compile(r"[A-Z]"), "an uppercase letter"),
    (re.compile(r"\d"), "a digit"),
    (re.compile(r"[^A-Za-z0-9]"), "a symbol"),
]
_COMMON_PASSWORDS = {
    "password", "password1", "password123", "12345678", "123456789", "qwerty123",
    "iloveyou", "admin123", "welcome1", "letmein1", "paypulse", "abc12345",
}


def validate_password_strength(password: str) -> Tuple[bool, str]:
    if len(password) < settings.PASSWORD_MIN_LENGTH:
        return False, f"Password must be at least {settings.PASSWORD_MIN_LENGTH} characters."
    if password.lower() in _COMMON_PASSWORDS:
        return False, "That password is too common. Choose something unique."
    missing = [label for rx, label in _PASSWORD_RULES if not rx.search(password)]
    if len(missing) > 1:  # require 3 of 4 classes
        return False, "Password must include at least three of: lowercase, uppercase, digit, symbol."
    return True, ""


def password_score(password: str) -> int:
    """0-4 score used by the frontend strength meter (mirrors zxcvbn-ish buckets)."""
    score = 0
    if len(password) >= 8:
        score += 1
    if len(password) >= 12:
        score += 1
    classes = sum(1 for rx, _ in _PASSWORD_RULES if rx.search(password))
    if classes >= 3:
        score += 1
    if classes == 4 and len(password) >= 10:
        score += 1
    return min(score, 4)


def get_password_hash(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except (ValueError, TypeError):
        return False


# ============================================================ encryption
_fernet = MultiFernet([Fernet(k) for k in settings.encryption_keys])


class DecryptionError(Exception):
    """Raised when stored ciphertext cannot be decrypted with any configured key."""


def encrypt_sensitive_data(plain_text: str) -> str:
    if plain_text is None or plain_text == "":
        return ""
    return _fernet.encrypt(plain_text.encode("utf-8")).decode("utf-8")


def decrypt_sensitive_data(cipher_text: str) -> str:
    """Never returns ciphertext. Raises DecryptionError so callers can respond safely."""
    if not cipher_text:
        return ""
    try:
        return _fernet.decrypt(cipher_text.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise DecryptionError("Stored value cannot be decrypted with the configured keys.") from exc


def rotate_ciphertext(cipher_text: str) -> str:
    """Re-encrypt with the primary key (used by scripts/rotate_encryption_key.py)."""
    return _fernet.rotate(cipher_text.encode("utf-8")).decode("utf-8") if cipher_text else ""


def mask_number(value: str, visible: int = 4, group: int = 4, bullet: str = "\u2022") -> str:
    digits = re.sub(r"\D", "", value or "")
    if len(digits) <= visible:
        return digits
    hidden = bullet * (len(digits) - visible)
    full = hidden + digits[-visible:]
    return " ".join(full[i : i + group] for i in range(0, len(full), group))


def mask_email(email: str) -> str:
    if not email or "@" not in email:
        return email or ""
    name, domain = email.split("@", 1)
    if len(name) <= 2:
        return f"{name[0]}*@{domain}"
    return f"{name[0]}{'*' * (len(name) - 2)}{name[-1]}@{domain}"


def mask_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) < 4:
        return phone or ""
    return f"{'*' * (len(digits) - 4)}{digits[-4:]}"


# ================================================================== JWT
def _encode(payload: Dict[str, Any], expires: timedelta, token_type: str) -> str:
    now = utcnow()
    payload = {
        **payload,
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + expires).timestamp()),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def create_access_token(user_id: int, role: str, session_id: str, extra: Dict[str, Any] | None = None) -> str:
    data = {"sub": str(user_id), "role": role, "sid": session_id}
    if extra:
        data.update(extra)
    return _encode(data, timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES), "access")


def create_refresh_token(user_id: int, session_id: str) -> Tuple[str, datetime]:
    expires = timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    token = _encode({"sub": str(user_id), "sid": session_id}, expires, "refresh")
    return token, utcnow() + expires


class TokenError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def decode_token(token: str, expected_type: str = "access") -> Dict[str, Any]:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise TokenError("token_expired", "Session expired. Please sign in again.") from exc
    except jwt.InvalidTokenError as exc:
        raise TokenError("token_invalid", "Invalid authentication token.") from exc
    if payload.get("type") != expected_type:
        raise TokenError("token_type", "Wrong token type.")
    return payload


# ============================================ opaque tokens (email links)
def generate_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(raw: str) -> str:
    """SHA-256 (keyed) — store only the hash of e-mail / reset tokens."""
    return hmac.new(settings.SECRET_KEY.encode(), raw.encode(), hashlib.sha256).hexdigest()


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a or "", b or "")


# ================================================================= TOTP
def generate_totp_secret() -> str:
    return pyotp.random_base32()


def totp_provisioning_uri(secret: str, account: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=account, issuer_name=settings.PROJECT_NAME)


def verify_totp(secret: str, code: str) -> bool:
    if not secret or not code:
        return False
    return pyotp.TOTP(secret).verify(code.strip().replace(" ", ""), valid_window=1)


def generate_backup_codes(n: int = 8) -> list[str]:
    return [f"{secrets.randbelow(10**4):04d}-{secrets.randbelow(10**4):04d}" for _ in range(n)]


# =========================================================== public IDs
_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I ambiguity


def generate_public_id(prefix: str = "PP", length: int = 8) -> str:
    return f"{prefix}-" + "".join(secrets.choice(_ID_ALPHABET) for _ in range(length))
