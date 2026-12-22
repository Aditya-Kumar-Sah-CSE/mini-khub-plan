"""Encryption-at-rest utilities for provider integration credentials.

Production recommendation:
  Prefer a dedicated secrets manager (AWS Secrets Manager, GCP Secret Manager,
  Azure Key Vault, or HashiCorp Vault) and inject credentials via environment
  variables. When credentials are stored in the database via the admin catalog
  UI, they are encrypted with Fernet (AES-128-CBC + HMAC-SHA256) and NEVER
  returned in plaintext or ciphertext by any API endpoint.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

SECRETS_MANAGER_NOTE = (
    "Encrypted at rest using Fernet (INFRA_ENCRYPTION_KEY). "
    "For production, prefer a dedicated secrets manager (AWS Secrets Manager, "
    "GCP Secret Manager, Azure Key Vault, or Vault) with env-var injection."
)


def _derive_fernet_key() -> bytes:
    explicit = os.getenv("INFRA_ENCRYPTION_KEY")
    if explicit and explicit.strip():
        raw = explicit.strip().encode("utf-8")
        # Accept either a valid 44-char Fernet key or hash arbitrary passphrase safely
        try:
            Fernet(raw)
            return raw
        except Exception:
            return base64.urlsafe_b64encode(hashlib.sha256(raw).digest())

    fallback_seed = (
        settings.AUTH_SECRET
        or settings.ADMIN_PASSWORD
        or "buildflow-dev-ephemeral-infra-key"
    )
    digest = hashlib.sha256(f"buildflow-infra-fernet:{fallback_seed}".encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def using_dedicated_encryption_key() -> bool:
    return bool(os.getenv("INFRA_ENCRYPTION_KEY", "").strip())


def encrypt_credentials(creds: dict[str, str]) -> str:
    """Encrypt a credentials mapping into an authenticated Fernet token string."""
    clean = {k.strip(): v for k, v in creds.items() if k.strip() and v is not None}
    payload = json.dumps(clean, separators=(",", ":")).encode("utf-8")
    return Fernet(_derive_fernet_key()).encrypt(payload).decode("ascii")


def decrypt_credentials(token: str | None) -> dict[str, Any]:
    """Decrypt a stored Fernet token; raises ValueError if tampered or wrong key."""
    if not token:
        return {}
    try:
        raw = Fernet(_derive_fernet_key()).decrypt(token.encode("ascii"))
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else {}
    except (InvalidToken, ValueError, json.JSONDecodeError) as exc:
        raise ValueError("Unable to decrypt stored integration credentials.") from exc

