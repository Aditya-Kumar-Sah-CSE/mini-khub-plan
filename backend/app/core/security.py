import base64
import hashlib
import hmac
import json
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from fastapi import HTTPException, Request, status
from app.core.config import settings


def generate_share_token() -> tuple[str, str, str]:
    """Return (raw_token, sha256_hash, safe_prefix) for private client links."""
    raw = f"bf_{secrets.token_urlsafe(32)}"
    return raw, hash_share_token(raw), f"{raw[:10]}..."


def hash_share_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def verify_razorpay_signature(
    order_id: str,
    payment_id: str,
    signature: str,
    secret: str | None,
) -> bool:
    """Verify Razorpay payment HMAC-SHA256 signature. Never trusts unverified payloads."""
    if not secret or not order_id or not payment_id or not signature:
        return False
    payload = f"{order_id}|{payment_id}".encode("utf-8")
    expected = hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


class InMemoryRateLimiter:
    """Thread-safe sliding-window rate limiter for public client endpoints."""

    def __init__(self, window_seconds: int = 60) -> None:
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, max_requests: int) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Please wait before trying again.",
                )
            bucket.append(now)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


public_rate_limiter = InMemoryRateLimiter(window_seconds=60)
login_rate_limiter = InMemoryRateLimiter(window_seconds=60)


def enforce_public_rate_limit(request: Request) -> None:
    client_host = request.client.host if request.client else "unknown"
    key = f"{client_host}:{request.url.path}"
    public_rate_limiter.check(key, settings.PUBLIC_RATE_LIMIT_PER_MINUTE)


def enforce_login_rate_limit(request: Request) -> None:
    client_host = request.client.host if request.client else "unknown"
    login_rate_limiter.check(f"login:{client_host}", 10)


def is_admin_auth_enabled() -> bool:
    return bool(settings.ADMIN_PASSWORD and settings.ADMIN_PASSWORD.strip())


def _get_signing_key() -> bytes:
    if settings.AUTH_SECRET and settings.AUTH_SECRET.strip():
        return settings.AUTH_SECRET.strip().encode("utf-8")
    seed = f"buildflow-auth:{settings.ADMIN_PASSWORD or ''}"
    return hashlib.sha256(seed.encode("utf-8")).digest()


def verify_admin_password(candidate: str) -> bool:
    if not is_admin_auth_enabled():
        return True
    expected = (settings.ADMIN_PASSWORD or "").encode("utf-8")
    return hmac.compare_digest(candidate.encode("utf-8"), expected)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_developer_token() -> tuple[str, datetime]:
    ttl_seconds = max(3600, int(settings.AUTH_TOKEN_TTL_HOURS or 168) * 3600)
    exp_ts = int(time.time()) + ttl_seconds
    payload_bytes = json.dumps({"sub": "developer", "exp": exp_ts}, separators=(",", ":")).encode(
        "utf-8"
    )
    payload_b64 = _b64url_encode(payload_bytes)
    sig = hmac.new(_get_signing_key(), payload_b64.encode("ascii"), hashlib.sha256).digest()
    token = f"{payload_b64}.{_b64url_encode(sig)}"
    return token, datetime.fromtimestamp(exp_ts, tz=timezone.utc)


def verify_developer_token(token: str | None) -> bool:
    if not token or "." not in token:
        return False
    parts = token.split(".")
    if len(parts) != 2:
        return False
    payload_b64, sig_b64 = parts
    expected_sig = hmac.new(
        _get_signing_key(), payload_b64.encode("ascii"), hashlib.sha256
    ).digest()
    if not hmac.compare_digest(sig_b64, _b64url_encode(expected_sig)):
        return False
    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if payload.get("sub") != "developer":
            return False
        exp = int(payload.get("exp", 0))
    except (ValueError, TypeError, json.JSONDecodeError):
        return False
    return exp > int(time.time())


def extract_bearer_token(request: Request) -> str | None:
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip() or None
    return None


def require_developer_auth(request: Request) -> None:
    """Protect developer endpoints when ADMIN_PASSWORD is configured on the server."""
    if not is_admin_auth_enabled():
        return
    token = extract_bearer_token(request)
    if not verify_developer_token(token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Developer authentication required.",
        )

