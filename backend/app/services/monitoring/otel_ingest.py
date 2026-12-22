"""Phase 4 OpenTelemetry (OTLP/HTTP JSON) ingest parser, PII scrubber, and persistence.

Protocol compatibility:
- OTLP/HTTP JSON (Content-Type: application/json) -> supported for traces, metrics, logs.
- OTLP/HTTP Protobuf (application/x-protobuf) -> HTTP 415 unless optional protobuf pkgs installed.
- OTLP/gRPC -> unsupported on standard HTTP PaaS (use Collector OTLP/HTTP exporter).

Security & bounded storage:
- PII/secret attribute stripping + Bearer token redaction inside text bodies.
- Per-trace span cap (25), bounded DB retention via prune_bounded_telemetry().
- Preserves sampling metadata (is_sampled, sample_rate) honestly.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.models.monitoring import (
    MonitoringLogEntry,
    MonitoringMetricPoint,
    MonitoringTrace,
    ProjectMonitoringConnection,
)
from app.services.monitoring.time_utils import prune_bounded_telemetry, utcnow_naive

MAX_OTLP_PAYLOAD_BYTES = 1_048_576  # 1 MiB strict ingest ceiling
MAX_SPANS_STORED_PER_TRACE = 25
MAX_LOG_MESSAGE_LEN = 2000

_SENSITIVE_KEY_TOKENS = (
    "authorization",
    "cookie",
    "password",
    "passwd",
    "secret",
    "token",
    "api_key",
    "apikey",
    "x-api-key",
    "credit_card",
    "card_number",
    "cvv",
    "ssn",
    "private_key",
)

_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=-]+", re.IGNORECASE)
_BASIC_RE = re.compile(r"(Basic\s+)[A-Za-z0-9+/=]+", re.IGNORECASE)


def scrub_text(text: str | None, max_len: int = MAX_LOG_MESSAGE_LEN) -> str:
    if not text:
        return ""
    cleaned = str(text)
    cleaned = _BEARER_RE.sub(r"\1[REDACTED]", cleaned)
    cleaned = _BASIC_RE.sub(r"\1[REDACTED]", cleaned)
    return cleaned[:max_len]


def _is_sensitive_key(key: str) -> bool:
    lk = key.strip().lower()
    return any(tok in lk for tok in _SENSITIVE_KEY_TOKENS)


def _extract_otlp_any_value(val_obj: Any) -> Any:
    if not isinstance(val_obj, dict):
        return val_obj
    if "stringValue" in val_obj:
        return scrub_text(str(val_obj["stringValue"]), max_len=300)
    if "intValue" in val_obj:
        try:
            return int(val_obj["intValue"])
        except (TypeError, ValueError):
            return str(val_obj["intValue"])
    if "doubleValue" in val_obj:
        return val_obj["doubleValue"]
    if "boolValue" in val_obj:
        return bool(val_obj["boolValue"])
    if "arrayValue" in val_obj and isinstance(val_obj["arrayValue"], dict):
        return [_extract_otlp_any_value(v) for v in (val_obj["arrayValue"].get("values") or [])[:10]]
    return "[complex]"


def scrub_otlp_attributes(attrs: Any) -> dict[str, Any]:
    """Convert OTLP [{key, value}] attribute list (or dict) into PII-scrubbed dict."""
    out: dict[str, Any] = {}
    if isinstance(attrs, list):
        for entry in attrs[:60]:
            if not isinstance(entry, dict) or not entry.get("key"):
                continue
            k = str(entry["key"])[:100]
            if _is_sensitive_key(k):
                out[k] = "[REDACTED]"
            else:
                out[k] = _extract_otlp_any_value(entry.get("value"))
    elif isinstance(attrs, dict):
        for k, v in list(attrs.items())[:60]:
            sk = str(k)[:100]
            out[sk] = "[REDACTED]" if _is_sensitive_key(sk) else scrub_text(str(v), max_len=300) if isinstance(v, str) else v
    return out


def _ns_to_utc(ns_val: Any) -> datetime:
    if ns_val is None:
        return utcnow_naive()
    try:
        ns = int(ns_val)
    except (TypeError, ValueError):
        return utcnow_naive()
    if ns <= 0:
        return utcnow_naive()
    return datetime.fromtimestamp(ns / 1_000_000_000.0, tz=timezone.utc).replace(tzinfo=None)


def _ns_diff_ms(start_ns: Any, end_ns: Any) -> float | None:
    try:
        s = int(start_ns)
        e = int(end_ns)
    except (TypeError, ValueError):
        return None
    if e < s:
        return None
    return round((e - s) / 1_000_000.0, 2)


def _extract_sample_rate(attrs: dict[str, Any]) -> tuple[bool, Decimal | None]:
    raw_rate = attrs.get("sample.rate") or attrs.get("sampling.rate") or attrs.get("sample_rate")
    if raw_rate is None:
        return True, None
    try:
        val = float(raw_rate)
        if 0.0 <= val <= 1.0:
            return True, Decimal(f"{val:.4f}")
    except (TypeError, ValueError):
        pass
    return True, None


def _normalize_metric_name(raw: str) -> str:
    low = (raw or "").strip().lower()
    if "db" in low and ("duration" in low or "latency" in low):
        return "db_latency_ms"
    if "http" in low and ("duration" in low or "latency" in low):
        return "api_latency_p95_ms"
    if "request" in low and "count" in low:
        return "http_requests"
    if "error" in low and "rate" in low:
        return "error_rate_pct"
    if "cpu" in low:
        return "cpu_pct"
    if "memory" in low or "ram" in low:
        return "ram_pct"
    return re.sub(r"[^a-z0-9_.]", "_", low)[:80] or "otel_metric"


def ingest_otlp_traces(
    db: Session,
    conn: ProjectMonitoringConnection,
    payload: dict[str, Any],
) -> dict[str, int]:
    resource_spans = payload.get("resourceSpans")
    if not isinstance(resource_spans, list):
        return {"traces_saved": 0, "spans_seen": 0, "metrics_saved": 0}

    grouped: dict[str, list[dict[str, Any]]] = {}
    spans_seen = 0
    for rs in resource_spans[:20]:
        if not isinstance(rs, dict):
            continue
        res_attrs = scrub_otlp_attributes(((rs.get("resource") or {}).get("attributes")) or [])
        svc_name = str(res_attrs.get("service.name") or conn.service_name or "")[:160] or None
        for ss in (rs.get("scopeSpans") or rs.get("instrumentationLibrarySpans") or [])[:20]:
            if not isinstance(ss, dict):
                continue
            for sp in (ss.get("spans") or [])[:100]:
                if not isinstance(sp, dict) or not sp.get("traceId"):
                    continue
                tid = str(sp["traceId"])[:100]
                attrs = scrub_otlp_attributes(sp.get("attributes") or [])
                dur_ms = _ns_diff_ms(sp.get("startTimeUnixNano"), sp.get("endTimeUnixNano"))
                status_obj = sp.get("status") if isinstance(sp.get("status"), dict) else {}
                # OTLP status code 2 == STATUS_CODE_ERROR
                is_err = status_obj.get("code") in (2, "STATUS_CODE_ERROR", "ERROR")
                http_status_raw = attrs.get("http.response.status_code") or attrs.get("http.status_code")
                http_status = None
                try:
                    if http_status_raw is not None:
                        http_status = int(http_status_raw)
                        if http_status >= 500:
                            is_err = True
                except (TypeError, ValueError):
                    http_status = None

                grouped.setdefault(tid, []).append(
                    {
                        "span_id": str(sp.get("spanId") or "")[:64],
                        "parent_span_id": str(sp.get("parentSpanId") or "")[:64] or None,
                        "name": scrub_text(str(sp.get("name") or "span"), max_len=200),
                        "service_name": svc_name,
                        "duration_ms": dur_ms,
                        "started_at": _ns_to_utc(sp.get("startTimeUnixNano")),
                        "is_error": is_err,
                        "is_db": bool(attrs.get("db.system") or attrs.get("db.statement")),
                        "http_method": (str(attrs.get("http.request.method") or attrs.get("http.method") or "")[:16] or None),
                        "http_route": (str(attrs.get("http.route") or attrs.get("url.path") or attrs.get("http.target") or "")[:250] or None),
                        "http_status": http_status,
                        "attributes": attrs,
                    }
                )
                spans_seen += 1

    traces_saved = 0
    metrics_saved = 0
    for tid, spans in grouped.items():
        # Pick root span (no parentSpanId) or longest span
        root = next((s for s in spans if not s["parent_span_id"]), None) or max(
            spans, key=lambda x: x["duration_ms"] or 0.0
        )
        total_dur = max((s["duration_ms"] or 0.0 for s in spans), default=0.0)
        db_dur = round(sum((s["duration_ms"] or 0.0) for s in spans if s["is_db"]), 2)
        has_err = any(s["is_error"] for s in spans)
        is_sampled, sample_rate = _extract_sample_rate(root["attributes"])
        started_at = min(s["started_at"] for s in spans)

        compact_spans = [
            {
                "span_id": s["span_id"],
                "parent_span_id": s["parent_span_id"],
                "name": s["name"],
                "duration_ms": s["duration_ms"],
                "is_error": s["is_error"],
                "is_db": s["is_db"],
                "attributes": s["attributes"],
            }
            for s in spans[:MAX_SPANS_STORED_PER_TRACE]
        ]

        existing = (
            db.query(MonitoringTrace)
            .filter(MonitoringTrace.connection_id == conn.id, MonitoringTrace.trace_id == tid)
            .first()
        )
        if existing is None:
            existing = MonitoringTrace(
                project_id=conn.project_id,
                connection_id=conn.id,
                provider_code="opentelemetry",
                environment=conn.environment,
                service_name=root["service_name"],
                trace_id=tid,
                root_span_name=root["name"],
                http_method=root["http_method"],
                http_route=root["http_route"],
                http_status=root["http_status"],
                duration_ms=Decimal(f"{total_dur:.2f}"),
                db_duration_ms=Decimal(f"{db_dur:.2f}") if db_dur > 0 else None,
                span_count=len(spans),
                is_error=has_err,
                is_sampled=is_sampled,
                sample_rate=sample_rate,
                spans_json=compact_spans,
                started_at=started_at,
            )
            db.add(existing)
        else:
            existing.duration_ms = Decimal(f"{total_dur:.2f}")
            existing.db_duration_ms = Decimal(f"{db_dur:.2f}") if db_dur > 0 else existing.db_duration_ms
            existing.span_count = max(existing.span_count, len(spans))
            existing.is_error = existing.is_error or has_err
            existing.spans_json = compact_spans
        traces_saved += 1

        # Record real DB latency aggregate point when a DB span actually arrived
        if db_dur > 0:
            db.add(
                MonitoringMetricPoint(
                    project_id=conn.project_id,
                    connection_id=conn.id,
                    provider_code="opentelemetry",
                    environment=conn.environment,
                    service_name=root["service_name"],
                    metric_name="db_latency_ms",
                    value=Decimal(f"{db_dur:.4f}"),
                    unit=" ms",
                    is_sampled=is_sampled,
                    sample_rate=sample_rate,
                    source_ref=f"trace:{tid}",
                    recorded_at=started_at,
                )
            )
            metrics_saved += 1

    db.flush()
    prune_bounded_telemetry(db, conn.project_id)
    return {"traces_saved": traces_saved, "spans_seen": spans_seen, "metrics_saved": metrics_saved}


def ingest_otlp_metrics(
    db: Session,
    conn: ProjectMonitoringConnection,
    payload: dict[str, Any],
) -> dict[str, int]:
    resource_metrics = payload.get("resourceMetrics")
    if not isinstance(resource_metrics, list):
        return {"metrics_saved": 0}

    saved = 0
    for rm in resource_metrics[:20]:
        if not isinstance(rm, dict):
            continue
        res_attrs = scrub_otlp_attributes(((rm.get("resource") or {}).get("attributes")) or [])
        svc_name = str(res_attrs.get("service.name") or conn.service_name or "")[:160] or None
        for sm in (rm.get("scopeMetrics") or [])[:20]:
            if not isinstance(sm, dict):
                continue
            for metric in (sm.get("metrics") or [])[:50]:
                if not isinstance(metric, dict) or not metric.get("name"):
                    continue
                norm_name = _normalize_metric_name(str(metric["name"]))
                unit = str(metric.get("unit") or "")[:30] or None

                data_points: list[dict[str, Any]] = []
                for kind in ("gauge", "sum"):
                    if isinstance(metric.get(kind), dict) and isinstance(metric[kind].get("dataPoints"), list):
                        data_points.extend(metric[kind]["dataPoints"])

                for dp in data_points[:50]:
                    if not isinstance(dp, dict):
                        continue
                    raw_val = dp.get("asDouble") if "asDouble" in dp else dp.get("asInt")
                    if raw_val is None:
                        continue
                    try:
                        dec_val = Decimal(str(raw_val)).quantize(Decimal("0.0001"))
                    except Exception:
                        continue
                    dp_attrs = scrub_otlp_attributes(dp.get("attributes") or [])
                    is_sampled, sample_rate = _extract_sample_rate(dp_attrs)
                    db.add(
                        MonitoringMetricPoint(
                            project_id=conn.project_id,
                            connection_id=conn.id,
                            provider_code="opentelemetry",
                            environment=conn.environment,
                            service_name=svc_name,
                            metric_name=norm_name,
                            value=dec_val,
                            unit=unit,
                            is_sampled=is_sampled,
                            sample_rate=sample_rate,
                            labels_json=dp_attrs,
                            source_ref=f"otlp:{metric['name']}",
                            recorded_at=_ns_to_utc(dp.get("timeUnixNano")),
                        )
                    )
                    saved += 1

    db.flush()
    prune_bounded_telemetry(db, conn.project_id)
    return {"metrics_saved": saved}


def ingest_otlp_logs(
    db: Session,
    conn: ProjectMonitoringConnection,
    payload: dict[str, Any],
) -> dict[str, int]:
    resource_logs = payload.get("resourceLogs")
    if not isinstance(resource_logs, list):
        return {"logs_saved": 0}

    saved = 0
    for rl in resource_logs[:20]:
        if not isinstance(rl, dict):
            continue
        res_attrs = scrub_otlp_attributes(((rl.get("resource") or {}).get("attributes")) or [])
        svc_name = str(res_attrs.get("service.name") or conn.service_name or "")[:160] or None
        for sl in (rl.get("scopeLogs") or [])[:20]:
            if not isinstance(sl, dict):
                continue
            for lr in (sl.get("logRecords") or [])[:100]:
                if not isinstance(lr, dict):
                    continue
                body = lr.get("body")
                msg_raw = (
                    str(body.get("stringValue") or "")
                    if isinstance(body, dict)
                    else str(body or "")
                )
                sev = str(lr.get("severityText") or "info").strip().lower()
                if sev not in ("debug", "info", "warn", "warning", "error", "fatal"):
                    sev = "info"
                if sev == "warning":
                    sev = "warn"
                attrs = scrub_otlp_attributes(lr.get("attributes") or [])
                db.add(
                    MonitoringLogEntry(
                        project_id=conn.project_id,
                        connection_id=conn.id,
                        provider_code="opentelemetry",
                        environment=conn.environment,
                        service_name=svc_name,
                        level=sev,
                        message=scrub_text(msg_raw),
                        trace_id=(str(lr.get("traceId"))[:100] if lr.get("traceId") else None),
                        attributes_json=attrs,
                        logged_at=_ns_to_utc(lr.get("timeUnixNano") or lr.get("observedTimeUnixNano")),
                    )
                )
                saved += 1

    db.flush()
    prune_bounded_telemetry(db, conn.project_id)
    return {"logs_saved": saved}

