"""Phase 3 read-only Sentry error tracking adapter.

Security & honesty guarantees:
- Strictly read-only Sentry REST API GET calls.
- Supports https://sentry.io (default) or SSRF-validated HTTPS self-hosted base_url.
- Validates external_org and external_project_id slugs to prevent path traversal.
- Decrypts token server-side only; never logs or returns credentials.
- Idempotently upserts MonitoringIncident rows while preserving linked_task_id.
- Zero dummy incidents or synthetic error/latency metrics.
"""

from __future__ import annotations

import re
import socket
from typing import Any

import httpx
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.models.monitoring import MonitoringIncident, ProjectMonitoringConnection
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
    ssrf_safe_get_json,
    validate_monitoring_url,
)
from app.services.monitoring.time_utils import normalize_utc, utcnow_naive

MAX_INCIDENTS_PER_CONNECTION = 200
_SLUG_RE = re.compile(r"^[A-Za-z0-9_.-]{1,120}$")


def _extract_token(credentials: dict[str, Any]) -> str | None:
    for key in ("api_token", "auth_token", "token", "access_token"):
        val = credentials.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return None


def _safe_https_url(raw: str | None) -> str | None:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    return cleaned[:500] if cleaned.startswith("https://") else None


def _map_severity(level: str | None) -> str:
    lv = (level or "").strip().lower()
    if lv in ("fatal", "critical"):
        return "critical"
    if lv in ("error", "warning"):
        return "warning"
    return "info"


def _map_status(raw: str | None) -> str:
    st = (raw or "").strip().lower()
    if st == "resolved":
        return "resolved"
    if st in ("ignored", "archived"):
        return "acknowledged"
    return "open"


class SentryAdapter(MonitoringAdapter):
    provider_code = "sentry"

    def __init__(
        self,
        *,
        resolver=socket.getaddrinfo,
        client_factory=httpx.Client,
    ) -> None:
        self._resolver = resolver
        self._client_factory = client_factory

    def _cap(self) -> dict[str, Any]:
        return CAPABILITY_BY_CODE.get(self.provider_code, {})

    def _base_url(self, conn: ProjectMonitoringConnection) -> str:
        raw = (conn.base_url or "https://sentry.io").strip().rstrip("/")
        return validate_monitoring_url(raw, resolver=self._resolver)

    def _validate_slugs(self, conn: ProjectMonitoringConnection) -> tuple[str, str] | None:
        org = (conn.external_org or "").strip()
        proj = (conn.external_project_id or "").strip()
        if not org or not proj or not _SLUG_RE.match(org) or not _SLUG_RE.match(proj):
            return None
        if ".." in org or ".." in proj:
            return None
        return org, proj

    def _headers(self, token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    def _get(self, url: str, headers: dict[str, str], params: dict[str, Any] | None = None) -> Any:
        return ssrf_safe_get_json(
            url,
            headers=headers,
            params=params,
            resolver=self._resolver,
            client_factory=self._client_factory,
        )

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
                message="Sentry Auth Token is required (project:read, event:read, org:read).",
                capabilities=self._cap(),
            )
        slugs = self._validate_slugs(conn)
        if not slugs:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Set both External Org slug and External Project slug.",
                capabilities=self._cap(),
            )
        org, proj = slugs
        try:
            base = self._base_url(conn)
            data = self._get(
                f"{base}/api/0/projects/{org}/{proj}/",
                headers=self._headers(token),
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        name = data.get("slug") if isinstance(data, dict) else proj
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message=f"Connected to Sentry project {org}/{name} (read-only).",
            capabilities=self._cap(),
        )

    def sync_to_db(
        self,
        db: Session,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        token = _extract_token(credentials)
        slugs = self._validate_slugs(conn)
        unavailable = [
            "Raw CPU/RAM and full infra logs are not exposed by Sentry API.",
            "p95 latency requires Sentry Performance Tracing enabled on the project.",
        ]
        if not token:
            return AdapterSyncResult(status="not_configured", message="Sentry Auth Token not configured.")
        if not slugs:
            return AdapterSyncResult(
                status="not_configured",
                message="Set valid External Org and External Project slugs.",
            )
        org, proj = slugs
        try:
            base = self._base_url(conn)
            issues = self._get(
                f"{base}/api/0/projects/{org}/{proj}/issues/",
                headers=self._headers(token),
                params={"statsPeriod": "14d", "limit": 25},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        if not isinstance(issues, list):
            return AdapterSyncResult(
                status="error",
                message="Unexpected Sentry issues response format.",
                unavailable_reasons=unavailable,
            )

        saved = 0
        for item in issues[:25]:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            ext_id = f"snt:{item['id']}"
            title = str(item.get("title") or item.get("culprit") or "Sentry Issue")[:250]
            culprit = item.get("culprit")
            meta = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
            message = str(meta.get("value") or culprit or "").strip() or None
            first_seen_raw = item.get("firstSeen")
            last_seen_raw = item.get("lastSeen")
            try:
                first_seen = normalize_utc(first_seen_raw) if first_seen_raw else utcnow_naive()
            except ValueError:
                first_seen = utcnow_naive()
            try:
                last_seen = normalize_utc(last_seen_raw) if last_seen_raw else first_seen
            except ValueError:
                last_seen = first_seen

            def _safe_int(val: Any) -> int | None:
                try:
                    return int(val) if val is not None else None
                except (TypeError, ValueError):
                    return None

            last_rel = item.get("lastRelease") if isinstance(item.get("lastRelease"), dict) else {}
            first_rel = item.get("firstRelease") if isinstance(item.get("firstRelease"), dict) else {}
            release_tag = (
                str(last_rel.get("version") or first_rel.get("version") or "")[:120] or None
            )
            mapped_status = _map_status(item.get("status"))
            severity = _map_severity(item.get("level"))

            existing = (
                db.query(MonitoringIncident)
                .filter(
                    MonitoringIncident.connection_id == conn.id,
                    MonitoringIncident.external_id == ext_id,
                )
                .first()
            )
            if existing is None:
                existing = MonitoringIncident(
                    project_id=conn.project_id,
                    connection_id=conn.id,
                    provider_code=conn.provider_code,
                    environment=conn.environment,
                    service_name=conn.service_name or proj,
                    external_id=ext_id,
                    incident_type="error",
                    severity=severity,
                    status=mapped_status,
                    title=title,
                    message=message,
                    affected_users=_safe_int(item.get("userCount")),
                    event_count=_safe_int(item.get("count")),
                    release_tag=release_tag,
                    first_seen_at=first_seen,
                    last_seen_at=last_seen,
                    resolved_at=utcnow_naive() if mapped_status == "resolved" else None,
                    source_url=_safe_https_url(item.get("permalink")),
                )
                db.add(existing)
            else:
                # Preserve existing.linked_task_id on re-sync!
                existing.severity = severity
                existing.status = mapped_status
                existing.title = title
                existing.message = message or existing.message
                existing.affected_users = _safe_int(item.get("userCount"))
                existing.event_count = _safe_int(item.get("count"))
                existing.release_tag = release_tag or existing.release_tag
                existing.last_seen_at = last_seen
                existing.source_url = _safe_https_url(item.get("permalink")) or existing.source_url
                if mapped_status == "resolved" and existing.resolved_at is None:
                    existing.resolved_at = utcnow_naive()
                elif mapped_status != "resolved":
                    existing.resolved_at = None
            saved += 1

        db.flush()
        # Keep bounded cap per connection (prune oldest unlinked resolved incidents first)
        overflow_ids = [
            row[0]
            for row in db.query(MonitoringIncident.id)
            .filter(
                MonitoringIncident.connection_id == conn.id,
                MonitoringIncident.linked_task_id.is_(None),
                MonitoringIncident.status == "resolved",
            )
            .order_by(desc(MonitoringIncident.last_seen_at), desc(MonitoringIncident.id))
            .offset(MAX_INCIDENTS_PER_CONNECTION)
            .all()
        ]
        if overflow_ids:
            db.query(MonitoringIncident).filter(MonitoringIncident.id.in_(overflow_ids)).delete(
                synchronize_session=False
            )

        return AdapterSyncResult(
            status="connected",
            incidents_saved=saved,
            message=f"Synced {saved} Sentry issues from {org}/{proj}.",
            unavailable_reasons=unavailable,
        )


def register_phase3_adapters() -> None:
    register_adapter(SentryAdapter())

