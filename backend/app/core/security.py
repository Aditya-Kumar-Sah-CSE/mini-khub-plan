import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque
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


def enforce_public_rate_limit(request: Request) -> None:
    client_host = request.client.host if request.client else "unknown"
    key = f"{client_host}:{request.url.path}"
    public_rate_limiter.check(key, settings.PUBLIC_RATE_LIMIT_PER_MINUTE)

