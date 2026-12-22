"""Phase 6 read-only PostHog Product Analytics adapter (HogQL).

Security & honesty guarantees:
- Strictly read-only HogQL SELECT queries (zero writes/mutations/captures).
- Supports https://us.posthog.com (default) or SSRF-validated EU/self-hosted base_url.
- Validates external_project_id to prevent path injection.
- Never fabricates visitors, active users, sessions, events, or retention.
- Bounded snapshot history (max 30 snapshots per connection).
"""

from __future__ import annotations

import re
import socket
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.models.monitoring import (
    MonitoringMetricPoint,
    MonitoringProductAnalytics,
    ProjectMonitoringConnection,
)
from app.services.monitoring.base import (
    AdapterSyncResult,
    ConnectionTestResult,
    MonitoringAdapter,
    register_adapter,
)
from app.services.monitoring.capabilities import CAPABILITY_BY_CODE
from app.services.monitoring.ssrf import (
    SSRFBlockedError,
    UpstreamAPIError,
    ssrf_safe_post_json,
    validate_monitoring_url,
)
from app.services.monitoring.time_utils import prune_bounded_telemetry, utcnow_naive

MAX_ANALYTICS_SNAPSHOTS_PER_CONN = 30
_PROJ_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _extract_token(credentials: dict[str, Any]) -> str | None:
    for key in ("api_token", "personal_api_key", "api_key", "token"):
        val = credentials.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return None


def _safe_int(val: Any) -> int | None:
    try:
        return int(float(val)) if val is not None else None
    except (TypeError, ValueError):
        return None


class PostHogAdapter(MonitoringAdapter):
    provider_code = "posthog"

    def __init__(self, *, resolver=socket.getaddrinfo, client_factory=httpx.Client) -> None:
        self._resolver = resolver
        self._client_factory = client_factory

    def _cap(self) -> dict[str, Any]:
        return CAPABILITY_BY_CODE.get(self.provider_code, {})

    def _base(self, conn: ProjectMonitoringConnection) -> str:
        raw = (conn.base_url or "https://us.posthog.com").strip().rstrip("/")
        return validate_monitoring_url(raw, resolver=self._resolver)

    def _project_id(self, conn: ProjectMonitoringConnection) -> str | None:
        pid = (conn.external_project_id or "").strip()
        if not pid or not _PROJ_ID_RE.match(pid):
            return None
        return pid

    def _hogql(self, conn: ProjectMonitoringConnection, token: str, query: str) -> dict[str, Any]:
        base = self._base(conn)
        pid = self._project_id(conn)
        if not pid:
            raise UpstreamAPIError("External Project ID (PostHog numeric project ID) is required.")
        data = ssrf_safe_post_json(
            f"{base}/api/projects/{pid}/query/",
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json_body={"query": {"kind": "HogQLQuery", "query": query}},
            resolver=self._resolver,
            client_factory=self._client_factory,
        )
        if not isinstance(data, dict):
            raise UpstreamAPIError("Malformed PostHog HogQL response.")
        return data

    def test_connection(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> ConnectionTestResult:
        token = _extract_token(credentials)
        if not token:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="PostHog Personal API Key is required (query:read, insight:read).",
                capabilities=self._cap(),
            )
        if not self._project_id(conn):
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Set External Project ID to your PostHog project ID.",
                capabilities=self._cap(),
            )
        try:
            self._hogql(
                conn,
                token,
                "SELECT count() FROM events WHERE timestamp >= now() - interval 1 day LIMIT 1",
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message="Connected to PostHog read-only HogQL query API.",
            capabilities=self._cap(),
        )

    def sync_to_db(
        self,
        db: Session,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        token = _extract_token(credentials)
        unavailable = ["Server CPU/RAM and database connection counts are not exposed by PostHog."]
        if not token:
            return AdapterSyncResult(status="not_configured", message="PostHog API key not configured.")
        if not self._project_id(conn):
            return AdapterSyncResult(status="not_configured", message="External Project ID is required.")

        try:
            summary_resp = self._hogql(
                conn,
                token,
                (
                    "SELECT uniqExact(distinct_id), uniqExact(person_id), "
                    "uniqExact(properties.$session_id), count() "
                    "FROM events WHERE timestamp >= now() - interval 1 day"
                ),
            )
            top_resp = self._hogql(
                conn,
                token,
                (
                    "SELECT event, count() AS c FROM events "
                    "WHERE timestamp >= now() - interval 7 day "
                    "GROUP BY event ORDER BY c DESC LIMIT 10"
                ),
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        sum_rows = summary_resp.get("results") or []
        first = sum_rows[0] if (isinstance(sum_rows, list) and sum_rows and isinstance(sum_rows[0], list)) else []
        visitors = _safe_int(first[0]) if len(first) > 0 else None
        active_users = _safe_int(first[1]) if len(first) > 1 else None
        sessions = _safe_int(first[2]) if len(first) > 2 else None
        total_events = _safe_int(first[3]) if len(first) > 3 else None

        top_events: list[dict[str, Any]] = []
        for row in (top_resp.get("results") or [])[:10]:
            if isinstance(row, list) and len(row) >= 2:
                top_events.append({"event": str(row[0])[:120], "count": _safe_int(row[1]) or 0})

        now = utcnow_naive()
        db.add(
            MonitoringProductAnalytics(
                project_id=conn.project_id,
                connection_id=conn.id,
                environment=conn.environment,
                window_label="24h",
                visitors=visitors,
                active_users=active_users,
                sessions=sessions,
                total_events=total_events,
                top_events_json=top_events,
                retention_json={},
                fetched_at=now,
            )
        )

        metrics_saved = 0
        if active_users is not None:
            db.add(
                MonitoringMetricPoint(
                    project_id=conn.project_id,
                    connection_id=conn.id,
                    provider_code="posthog",
                    environment=conn.environment,
                    service_name=conn.service_name,
                    metric_name="active_users",
                    value=Decimal(str(active_users)),
                    unit=" users",
                    is_sampled=False,
                    source_ref="posthog:hogql:24h",
                    recorded_at=now,
                )
            )
            metrics_saved = 1

        db.flush()
        overflow_ids = [
            row[0]
            for row in db.query(MonitoringProductAnalytics.id)
            .filter(MonitoringProductAnalytics.connection_id == conn.id)
            .order_by(desc(MonitoringProductAnalytics.fetched_at), desc(MonitoringProductAnalytics.id))
            .offset(MAX_ANALYTICS_SNAPSHOTS_PER_CONN)
            .all()
        ]
        if overflow_ids:
            db.query(MonitoringProductAnalytics).filter(
                MonitoringProductAnalytics.id.in_(overflow_ids)
            ).delete(synchronize_session=False)
        prune_bounded_telemetry(db, conn.project_id)

        return AdapterSyncResult(
            status="connected",
            metrics_saved=metrics_saved,
            message=f"Synced PostHog snapshot ({active_users if active_users is not None else 0} active users, {len(top_events)} top events).",
            unavailable_reasons=unavailable,
        )


def register_phase6_adapters() -> None:
    register_adapter(PostHogAdapter())

