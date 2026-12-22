"""Phase 5 LGTM adapters: Grafana (server-side proxy only), Prometheus, Loki, Tempo.

Mandatory guarantees:
- Grafana service account tokens NEVER leave the backend; browser receives only safe metadata.
- Prometheus, Loki, and Tempo execute strictly bounded read-only queries — BuildFlow NEVER
  mirrors full TSDB, log streams, or trace stores.
- Every outbound URL passes validate_monitoring_url() + follow_redirects=False.
- Log messages from Loki pass scrub_text() to redact Bearer/Basic credentials.
"""

from __future__ import annotations

import base64
import re
import socket
import time
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.models.monitoring import (
    MonitoringLogEntry,
    MonitoringMetricPoint,
    MonitoringTrace,
    ProjectMonitoringConnection,
)
from app.services.monitoring.base import (
    AdapterSyncResult,
    ConnectionTestResult,
    MonitoringAdapter,
    register_adapter,
)
from app.services.monitoring.capabilities import CAPABILITY_BY_CODE
from app.services.monitoring.otel_ingest import scrub_text
from app.services.monitoring.ssrf import (
    SSRFBlockedError,
    UpstreamAPIError,
    ssrf_safe_get_json,
    validate_monitoring_url,
)
from app.services.monitoring.time_utils import prune_bounded_telemetry, utcnow_naive

LGTM_PROVIDER_CODES = frozenset({"grafana_cloud", "prometheus", "loki", "tempo"})
_UID_RE = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
_SAFE_LABEL_VAL_RE = re.compile(r"^[A-Za-z0-9_.:/-]{1,80}$")


def _build_headers(credentials: dict[str, Any], conn: ProjectMonitoringConnection, include_org: bool = False) -> dict[str, str]:
    headers: dict[str, str] = {"Accept": "application/json"}
    token = (
        credentials.get("api_token")
        or credentials.get("token")
        or credentials.get("service_account_token")
    )
    user = credentials.get("username")
    pw = credentials.get("password")
    if isinstance(token, str) and token.strip():
        headers["Authorization"] = f"Bearer {token.strip()}"
    elif isinstance(user, str) and user.strip() and isinstance(pw, str):
        raw = base64.b64encode(f"{user.strip()}:{pw}".encode("utf-8")).decode("ascii")
        headers["Authorization"] = f"Basic {raw}"
    if include_org and conn.external_org and conn.external_org.strip():
        headers["X-Scope-OrgID"] = conn.external_org.strip()
    return headers


def _ns_to_utc(ns_str: Any) -> datetime:
    try:
        ns = int(ns_str)
        if ns > 0:
            return datetime.fromtimestamp(ns / 1_000_000_000.0, tz=timezone.utc).replace(tzinfo=None)
    except (TypeError, ValueError):
        pass
    return utcnow_naive()


class _BaseLGTMAdapter(MonitoringAdapter):
    def __init__(self, *, resolver=socket.getaddrinfo, client_factory=httpx.Client) -> None:
        self._resolver = resolver
        self._client_factory = client_factory

    def _cap(self) -> dict[str, Any]:
        return CAPABILITY_BY_CODE.get(self.provider_code, {})

    def _base(self, conn: ProjectMonitoringConnection) -> str:
        if not conn.base_url:
            raise SSRFBlockedError("Base URL is required for this provider.")
        return validate_monitoring_url(conn.base_url.rstrip("/"), resolver=self._resolver)

    def _get(self, url: str, headers: dict[str, str], params: dict[str, Any] | None = None) -> Any:
        return ssrf_safe_get_json(
            url,
            headers=headers,
            params=params,
            resolver=self._resolver,
            client_factory=self._client_factory,
        )


class GrafanaAdapter(_BaseLGTMAdapter):
    provider_code = "grafana_cloud"

    def test_connection(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> ConnectionTestResult:
        try:
            base = self._base(conn)
            headers = _build_headers(credentials, conn)
            data = self._get(f"{base}/api/search", headers=headers, params={"type": "dash-db", "limit": 5})
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        count = len(data) if isinstance(data, list) else 0
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message=f"Grafana server-side proxy verified ({count} dashboard(s) visible; token never exposed to browser).",
            capabilities=self._cap(),
        )

    def list_dashboards_proxy(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> list[dict[str, Any]]:
        base = self._base(conn)
        headers = _build_headers(credentials, conn)
        data = self._get(f"{base}/api/search", headers=headers, params={"type": "dash-db", "limit": 50})
        if not isinstance(data, list):
            raise UpstreamAPIError("Unexpected Grafana search response format.")
        return [
            {
                "uid": str(item.get("uid") or ""),
                "title": str(item.get("title") or "Untitled Dashboard")[:160],
                "folder_title": str(item.get("folderTitle") or "General")[:120],
                "tags": [str(t)[:40] for t in (item.get("tags") or [])[:10]],
                "proxy_only": True,
            }
            for item in data[:50]
            if isinstance(item, dict) and item.get("uid")
        ]

    def get_dashboard_proxy(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
        uid: str,
    ) -> dict[str, Any]:
        cleaned_uid = (uid or "").strip()
        if not _UID_RE.match(cleaned_uid):
            raise UpstreamAPIError("Invalid Grafana dashboard UID.", status_code=400)
        base = self._base(conn)
        headers = _build_headers(credentials, conn)
        data = self._get(f"{base}/api/dashboards/uid/{cleaned_uid}", headers=headers)
        dash = (data.get("dashboard") or {}) if isinstance(data, dict) else {}
        panels = dash.get("panels") if isinstance(dash.get("panels"), list) else []
        return {
            "uid": cleaned_uid,
            "title": str(dash.get("title") or "Dashboard")[:160],
            "panel_count": len(panels),
            "panels": [
                {
                    "id": p.get("id"),
                    "title": str(p.get("title") or "Panel")[:120],
                    "type": str(p.get("type") or "unknown")[:40],
                }
                for p in panels[:30]
                if isinstance(p, dict)
            ],
            "proxy_only": True,
        }

    def sync_to_db(self, db: Session, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> AdapterSyncResult:
        try:
            dashes = self.list_dashboards_proxy(conn, credentials)
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc))
        return AdapterSyncResult(
            status="connected",
            message=f"Verified Grafana proxy access ({len(dashes)} dashboards). Tokens remain server-side only.",
            unavailable_reasons=["Direct browser token embeds are intentionally disabled for security."],
        )


class PrometheusAdapter(_BaseLGTMAdapter):
    provider_code = "prometheus"

    def test_connection(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> ConnectionTestResult:
        try:
            base = self._base(conn)
            data = self._get(
                f"{base}/api/v1/query",
                headers=_build_headers(credentials, conn),
                params={"query": "up"},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        if not isinstance(data, dict) or data.get("status") != "success":
            return ConnectionTestResult(ok=False, status="error", message="Prometheus returned non-success status.", capabilities=self._cap())
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message="Connected to Prometheus HTTP API (bounded aggregate queries only).",
            capabilities=self._cap(),
        )

    def instant_query(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any], expr: str) -> dict[str, Any]:
        cleaned = (expr or "").strip()
        if not cleaned or len(cleaned) > 300:
            raise UpstreamAPIError("PromQL query must be 1–300 characters.", status_code=400)
        base = self._base(conn)
        data = self._get(
            f"{base}/api/v1/query",
            headers=_build_headers(credentials, conn),
            params={"query": cleaned},
        )
        if not isinstance(data, dict) or data.get("status") != "success":
            raise UpstreamAPIError("Prometheus query failed or returned non-success status.")
        raw_results = ((data.get("data") or {}).get("result")) or []
        bounded = raw_results[:20] if isinstance(raw_results, list) else []
        return {
            "result_type": (data.get("data") or {}).get("resultType", "vector"),
            "results": bounded,
            "truncated": isinstance(raw_results, list) and len(raw_results) > 20,
        }

    def sync_to_db(self, db: Session, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> AdapterSyncResult:
        # Store strictly single normalized aggregate values — NEVER mirror TSDB!
        queries = [
            ("cpu_pct", "avg(100 - (avg by (instance) (rate(node_cpu_seconds_total{mode='idle'}[5m])) * 100))", "%"),
            ("ram_pct", "avg((1 - (node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)) * 100)", "%"),
            ("uptime_pct", "avg(up) * 100", "%"),
        ]
        saved = 0
        now = utcnow_naive()
        unavailable: list[str] = ["BuildFlow stores bounded aggregate snapshots only — full Prometheus TSDB is never mirrored."]
        try:
            for metric_name, expr, unit in queries:
                res = self.instant_query(conn, credentials, expr)
                results = res.get("results") or []
                if not results or not isinstance(results[0], dict):
                    continue
                val_pair = results[0].get("value")
                if not isinstance(val_pair, list) or len(val_pair) < 2:
                    continue
                try:
                    dec_val = Decimal(str(val_pair[1])).quantize(Decimal("0.0001"))
                except Exception:
                    continue
                db.add(
                    MonitoringMetricPoint(
                        project_id=conn.project_id,
                        connection_id=conn.id,
                        provider_code="prometheus",
                        environment=conn.environment,
                        service_name=conn.service_name,
                        metric_name=metric_name,
                        value=dec_val,
                        unit=unit,
                        is_sampled=False,
                        source_ref="prometheus:/api/v1/query",
                        recorded_at=now,
                    )
                )
                saved += 1
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        db.flush()
        prune_bounded_telemetry(db, conn.project_id)
        return AdapterSyncResult(
            status="connected",
            metrics_saved=saved,
            message=f"Saved {saved} bounded Prometheus aggregate metric(s).",
            unavailable_reasons=unavailable,
        )


class LokiAdapter(_BaseLGTMAdapter):
    provider_code = "loki"

    def test_connection(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> ConnectionTestResult:
        try:
            base = self._base(conn)
            data = self._get(
                f"{base}/loki/api/v1/labels",
                headers=_build_headers(credentials, conn, include_org=True),
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        if not isinstance(data, dict) or data.get("status") != "success":
            return ConnectionTestResult(ok=False, status="error", message="Loki returned non-success status.", capabilities=self._cap())
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message="Connected to Loki HTTP API (bounded excerpt cache, max 500 logs/project).",
            capabilities=self._cap(),
        )

    def sync_to_db(self, db: Session, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> AdapterSyncResult:
        svc = (conn.service_name or "").strip()
        selector = f'{{app="{svc}"}}' if svc and _SAFE_LABEL_VAL_RE.match(svc) else '{job=~".+"}'
        end_ns = int(time.time() * 1_000_000_000)
        start_ns = end_ns - (3600 * 1_000_000_000)
        unavailable = ["Bounded excerpt cache (max 500 logs/project); full Loki logs stay in Loki."]
        try:
            base = self._base(conn)
            data = self._get(
                f"{base}/loki/api/v1/query_range",
                headers=_build_headers(credentials, conn, include_org=True),
                params={"query": selector, "start": str(start_ns), "end": str(end_ns), "limit": 50},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        streams = ((data.get("data") or {}).get("result")) if isinstance(data, dict) else None
        if not isinstance(streams, list):
            return AdapterSyncResult(status="error", message="Unexpected Loki query_range payload.", unavailable_reasons=unavailable)

        saved = 0
        for st in streams[:20]:
            if not isinstance(st, dict):
                continue
            labels = st.get("stream") if isinstance(st.get("stream"), dict) else {}
            lvl = str(labels.get("level") or "info").lower()
            if lvl not in ("debug", "info", "warn", "error", "fatal"):
                lvl = "info"
            for entry in (st.get("values") or [])[:50]:
                if not isinstance(entry, list) or len(entry) < 2:
                    continue
                msg = scrub_text(str(entry[1]))
                if saved >= 50:
                    break
                db.add(
                    MonitoringLogEntry(
                        project_id=conn.project_id,
                        connection_id=conn.id,
                        provider_code="loki",
                        environment=conn.environment,
                        service_name=conn.service_name or str(labels.get("app") or labels.get("job") or "")[:160] or None,
                        level=lvl,
                        message=msg,
                        trace_id=(str(labels.get("trace_id"))[:100] if labels.get("trace_id") else None),
                        attributes_json={k: scrub_text(str(v), max_len=120) for k, v in list(labels.items())[:15]},
                        logged_at=_ns_to_utc(entry[0]),
                    )
                )
                saved += 1

        db.flush()
        prune_bounded_telemetry(db, conn.project_id)
        return AdapterSyncResult(
            status="connected",
            logs_saved=saved,
            message=f"Cached {saved} bounded Loki log excerpt(s).",
            unavailable_reasons=unavailable,
        )


class TempoAdapter(_BaseLGTMAdapter):
    provider_code = "tempo"

    def test_connection(self, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> ConnectionTestResult:
        try:
            base = self._base(conn)
            self._get(
                f"{base}/api/search",
                headers=_build_headers(credentials, conn, include_org=True),
                params={"limit": 1},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message="Connected to Tempo HTTP API (bounded summary cache, max 200 traces/project).",
            capabilities=self._cap(),
        )

    def sync_to_db(self, db: Session, conn: ProjectMonitoringConnection, credentials: dict[str, Any]) -> AdapterSyncResult:
        unavailable = ["Bounded trace summaries only (max 200/project); full span trees remain in Tempo."]
        try:
            base = self._base(conn)
            data = self._get(
                f"{base}/api/search",
                headers=_build_headers(credentials, conn, include_org=True),
                params={"limit": 20},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        traces = data.get("traces") if isinstance(data, dict) else None
        if not isinstance(traces, list):
            return AdapterSyncResult(status="error", message="Unexpected Tempo search payload.", unavailable_reasons=unavailable)

        saved = 0
        for item in traces[:20]:
            if not isinstance(item, dict) or not item.get("traceID"):
                continue
            tid = str(item["traceID"])[:100]
            dur_ms = item.get("durationMs")
            try:
                dur_dec = Decimal(f"{float(dur_ms):.2f}") if dur_ms is not None else None
            except (TypeError, ValueError):
                dur_dec = None

            existing = (
                db.query(MonitoringTrace)
                .filter(MonitoringTrace.connection_id == conn.id, MonitoringTrace.trace_id == tid)
                .first()
            )
            started_at = _ns_to_utc(item.get("startTimeUnixNano"))
            if existing is None:
                db.add(
                    MonitoringTrace(
                        project_id=conn.project_id,
                        connection_id=conn.id,
                        provider_code="tempo",
                        environment=conn.environment,
                        service_name=str(item.get("rootServiceName") or conn.service_name or "")[:160] or None,
                        trace_id=tid,
                        root_span_name=str(item.get("rootTraceName") or "Tempo Trace")[:200],
                        duration_ms=dur_dec,
                        span_count=1,
                        is_error=False,
                        is_sampled=True,
                        spans_json=[],
                        started_at=started_at,
                    )
                )
            else:
                if dur_dec is not None:
                    existing.duration_ms = dur_dec
            saved += 1

        db.flush()
        prune_bounded_telemetry(db, conn.project_id)
        return AdapterSyncResult(
            status="connected",
            traces_saved=saved,
            message=f"Synced {saved} bounded Tempo trace summary record(s).",
            unavailable_reasons=unavailable,
        )


def register_phase5_adapters() -> None:
    register_adapter(GrafanaAdapter())
    register_adapter(PrometheusAdapter())
    register_adapter(LokiAdapter())
    register_adapter(TempoAdapter())

