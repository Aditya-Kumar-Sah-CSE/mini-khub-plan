"""Shared database-backed sliding-window rate limiter for production multi-worker safety.

Unlike process-local InMemoryRateLimiter, buckets persisted in
monitoring_rate_limit_buckets are shared across all FastAPI worker processes.
For very high ingest volume, deploy behind Redis (REDIS_URL) or an API gateway.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.monitoring import MonitoringRateLimitBucket


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class SharedRateLimiter:
    def __init__(self, window_seconds: int = 60) -> None:
        self.window_seconds = window_seconds

    def check(self, db: Session, key: str, max_requests: int) -> None:
        now = _utcnow()
        cutoff = now - timedelta(seconds=self.window_seconds)

        # Clean expired hits for this bucket key
        db.query(MonitoringRateLimitBucket).filter(
            MonitoringRateLimitBucket.bucket_key == key,
            MonitoringRateLimitBucket.hit_at <= cutoff,
        ).delete(synchronize_session=False)

        count = (
            db.query(MonitoringRateLimitBucket)
            .filter(
                MonitoringRateLimitBucket.bucket_key == key,
                MonitoringRateLimitBucket.hit_at > cutoff,
            )
            .count()
        )
        if count >= max(1, max_requests):
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded across shared limiter. Please retry shortly.",
            )

        db.add(MonitoringRateLimitBucket(bucket_key=key, hit_at=now))
        db.commit()


shared_monitoring_limiter = SharedRateLimiter(window_seconds=60)

