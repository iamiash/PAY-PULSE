#!/usr/bin/env python
"""Print fresh secrets for .env — run once per environment, never commit the output."""
import secrets

from cryptography.fernet import Fernet

print("# Paste into backend/.env (keep private)")
print(f"SECRET_KEY={secrets.token_urlsafe(64)}")
print(f"ENCRYPTION_KEY={Fernet.generate_key().decode()}")
print(f"SUPER_ADMIN_PASSWORD={secrets.token_urlsafe(18)}")