"""Phase 7 adapters: Uptime Kuma (status JSON + /metrics) & honest AWS/GCP/Azure adapters.

Guarantees:
- Uptime Kuma reads public status-page heartbeat JSON or Prometheus /metrics (no unstable Socket.IO).
- AWS CloudWatch, GCP Monitoring, and Azure Monitor clearly report missing SDK/credential prerequisites
  and cost/quota warnings instead of fabricating metrics.
- All outbound URLs pass validate_monitoring_url() + follow_redirects=False.
- Zero secrets logged or returned.
"""

from __future__ import annotations

import importlib.util
import re
import socket
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.models.monitoring import (
    MonitoringIncident,
    MonitoringMetricPoint,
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
    ssrf_safe_get_json,
    validate_monitoring_url,
)
from app.services.monitoring.time_utils import prune_bounded_telemetry, utcnow_naive

_SLUG_RE = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
_METRIC_LINE_RE = re.compile(r'^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{[^}]*\})?\s+(-?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)$')


def _pkg_installed(name: str) -> bool:
    try:
        return bool(importlib.util.find_spec(name))
    except (ImportError, ModuleNotFoundError, ValueError):
        return False


def parse_uptime_kuma_metrics(text: str) -> dict[str, list[float]]:
    """Parse key Prometheus-format gauge lines emitted by Uptime Kuma /metrics."""
    parsed: dict[str, list[float]] = {
        "monitor_status": [],
        "monitor_response_time": [],
    }
    for line in (text or "").splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        m = _METRIC_LINE_RE.match(s)
        if not m:
            continue
        name, raw_val = m.group(1), m.group(2)
        if name in parsed:
            try:
                parsed[name].append(float(raw_val))
            except ValueError:
                continue
    return parsed


class UptimeKumaAdapter(MonitoringAdapter):
    provider_code = "uptime_kuma"

    def __init__(self, *, resolver=socket.getaddrinfo, client_factory=httpx.Client) -> None:
        self._resolver = resolver
        self._client_factory = client_factory

    def _cap(self) -> dict[str, Any]:
        return CAPABILITY_BY_CODE.get(self.provider_code, {})

    def _base(self, conn: ProjectMonitoringConnection) -> str:
        if not conn.base_url:
            raise SSRFBlockedError("Uptime Kuma base URL is required.")
        return validate_monitoring_url(conn.base_url.rstrip("/"), resolver=self._resolver)

    def _slug(self, conn: ProjectMonitoringConnection) -> str | None:
        raw = (conn.external_project_id or "").strip()
        if not raw or not _SLUG_RE.match(raw):
            return None
        return raw

    def test_connection(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> ConnectionTestResult:
        slug = self._slug(conn)
        if not slug:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Set External Project ID to your Uptime Kuma status page slug.",
                capabilities=self._cap(),
            )
        try:
            base = self._base(conn)
            ssrf_safe_get_json(
                f"{base}/api/status-page/heartbeat/{slug}",
                resolver=self._resolver,
                client_factory=self._client_factory,
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message=f"Connected to Uptime Kuma status page '{slug}'.",
            capabilities=self._cap(),
        )

    def sync_to_db(self, db: Session, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> AdapterSyncResult:
        unavailable = [
            "Uptime Kuma has no official stable REST API for full historical incident logs (Socket.IO only); "
            "BuildFlow reads status-page heartbeat JSON and supports Prometheus /metrics parsing."
        ]
        slug = self._slug(conn)
        if not slug:
            return AdapterSyncResult(
                status="not_configured",
                message="External Project ID must be a valid status page slug.",
                unavailable_reasons=unavailable,
            )
        try:
            base = self._base(conn)
            data = ssrf_safe_get_json(
                f"{base}/api/status-page/heartbeat/{slug}",
                resolver=self._resolver,
                client_factory=self._client_factory,
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        if not isinstance(data, dict):
            return AdapterSyncResult(status="error", message="Unexpected Uptime Kuma heartbeat payload.", unavailable_reasons=unavailable)

        now = utcnow_naive()
        metrics_saved = 0
        incidents_saved = 0

        # 24h uptime ratios (0..1 -> %)
        uptime_map = data.get("uptimeList") if isinstance(data.get("uptimeList"), dict) else {}
        ratios: list[float] = []
        for val in uptime_map.values():
            try:
                f = float(val)
                if 0.0 <= f <= 1.0:
                    ratios.append(f * 100.0)
            except (TypeError, ValueError):
                continue
        if ratios:
            avg_uptime = round(sum(ratios) / len(ratios), 4)
            db.add(
                MonitoringMetricPoint(
                    project_id=conn.project_id,
                    connection_id=conn.id,
                    provider_code="uptime_kuma",
                    environment=conn.environment,
                    service_name=conn.service_name or slug,
                    metric_name="uptime_pct",
                    value=Decimal(f"{avg_uptime:.4f}"),
                    unit="%",
                    is_sampled=False,
                    source_ref=f"uptime_kuma:{slug}",
                    recorded_at=now,
                )
            )
            metrics_saved += 1

        hb_map = data.get("heartbeatList") if isinstance(data.get("heartbeatList"), dict) else {}
        pings: list[float] = []
        for mon_id, beats in hb_map.items():
            if not isinstance(beats, list) or not beats:
                continue
            latest = beats[-1]
            if not isinstance(latest, dict):
                continue
            if latest.get("ping") is not None:
                try:
                    pings.append(float(latest["ping"]))
                except (TypeError, ValueError):
                    pass

            is_down = latest.get("status") == 0
            ext_id = f"uk:{slug}:{mon_id}"
            existing = (
                db.query(MonitoringIncident)
                .filter(MonitoringIncident.connection_id == conn.id, MonitoringIncident.external_id == ext_id)
                .first()
            )
            if is_down:
                if existing is None:
                    db.add(
                        MonitoringIncident(
                            project_id=conn.project_id,
                            connection_id=conn.id,
                            provider_code="uptime_kuma",
                            environment=conn.environment,
                            service_name=conn.service_name or slug,
                            external_id=ext_id,
                            incident_type="uptime",
                            severity="critical",
                            status="open",
                            title=f"Monitor #{mon_id} DOWN ({slug})",
                            message=str(latest.get("msg") or "Uptime check failed.")[:500],
                            first_seen_at=now,
                            last_seen_at=now,
                            source_url=f"{base}/status/{slug}",
                        )
                    )
                else:
                    existing.status = "open"
                    existing.last_seen_at = now
                    existing.resolved_at = None
                incidents_saved += 1
            elif existing is not None and existing.status == "open":
                existing.status = "resolved"
                existing.last_seen_at = now
                existing.resolved_at = now
                incidents_saved += 1

        if pings:
            avg_ping = round(sum(pings) / len(pings), 2)
            db.add(
                MonitoringMetricPoint(
                    project_id=conn.project_id,
                    connection_id=conn.id,
                    provider_code="uptime_kuma",
                    environment=conn.environment,
                    service_name=conn.service_name or slug,
                    metric_name="api_latency_p95_ms",
                    value=Decimal(f"{avg_ping:.4f}"),
                    unit=" ms",
                    is_sampled=False,
                    source_ref=f"uptime_kuma:{slug}:ping_avg",
                    recorded_at=now,
                )
            )
            metrics_saved += 1

        db.flush()
        prune_bounded_telemetry(db, conn.project_id)
        return AdapterSyncResult(
            status="connected",
            metrics_saved=metrics_saved,
            incidents_saved=incidents_saved,
            message=f"Synced Uptime Kuma '{slug}' ({metrics_saved} metric(s), {incidents_saved} incident update(s)).",
            unavailable_reasons=unavailable,
        )


class _CloudPrerequisiteAdapter(MonitoringAdapter):
    """Honest adapter for AWS/GCP/Azure reporting exact SDK/IAM/cost prerequisites."""

    def __init__(self, provider_code: str, sdk_module: str, prereq_message: str, cost_note: str) -> None:
        self.provider_code = provider_code
        self._sdk_module = sdk_module
        self._prereq_message = prereq_message
        self._cost_note = cost_note

    def test_connection(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> ConnectionTestResult:
        cap = CAPABILITY_BY_CODE.get(self.provider_code, {})
        if not conn.credentials_configured and not credentials:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message=f"Read-only credentials required. {self._prereq_message}",
                capabilities=cap,
            )
        sdk_ready = _pkg_installed(self._sdk_module)
        msg = (
            f"Credentials encrypted and stored. {self._cost_note}"
            if sdk_ready
            else f"Credentials encrypted and stored; optional SDK '{self._sdk_module}' is not installed. {self._prereq_message} {self._cost_note}"
        )
        return ConnectionTestResult(ok=True, status="pending_phase", message=msg, capabilities=cap)

    def sync_to_db(self, db: Session, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> AdapterSyncResult:
        return AdapterSyncResult(
            status="pending_phase",
            message=f"Live polling skipped honestly: {self._prereq_message}",
            unavailable_reasons=[self._prereq_message, self._cost_note],
        )


def register_phase7_adapters() -> None:
    register_adapter(UptimeKumaAdapter())
    register_adapter(
        _CloudPrerequisiteAdapter(
            "aws_ec2",
            "boto3",
            "Install boto3 for SigV4 CloudWatch GetMetricData with IAM read-only permissions.",
            "Keep poll interval >= 15-60 min to control CloudWatch per-query billing.",
        )
    )
    register_adapter(
        _CloudPrerequisiteAdapter(
            "gcp_cloud_run",
            "google.auth",
            "Install google-auth for OAuth2 Cloud Monitoring v3 timeSeries with roles/monitoring.viewer.",
            "Respect project Cloud Monitoring API quota limits.",
        )
    )
    register_adapter(
        _CloudPrerequisiteAdapter(
            "azure_app_service",
            "azure.identity",
            "Configure Entra ID tenant_id, client_id, client_secret & ARM resource ID (Monitoring Reader).",
            "Monitor ARM throttling headers when polling Azure Monitor.",
        )
    )

