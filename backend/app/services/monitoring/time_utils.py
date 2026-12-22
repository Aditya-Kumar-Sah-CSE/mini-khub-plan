"""UTC timestamp normalization, clock-skew tolerance, and bounded retention utilities."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.models.monitoring import (
    MonitoringLogEntry,
    MonitoringMetricPoint,
    MonitoringTrace,
)

# Bounded aggregation/retention caps — BuildFlow NEVER mirrors full Prometheus/Loki/Tempo datasets
MAX_LOG_ENTRIES_PER_PROJECT = 500
MAX_TRACES_PER_PROJECT = 200
MAX_METRIC_POINTS_PER_SERIES = 1000
RETENTION_DAYS_DEFAULT = 30
CLOCK_SKEW_TOLERANCE_SECONDS = 120


def utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def normalize_utc(value: datetime | str | None) -> datetime:
    """Convert any aware/naive datetime or ISO-8601 string into naive UTC."""
    if value is None:
        return utcnow_naive()
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        parsed = datetime.fromisoformat(cleaned)
        if parsed.tzinfo is not None:
            return parsed.astimezone(timezone.utc).replace(tzinfo=None)
        return parsed
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def to_iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    normalized = normalize_utc(value)
    return normalized.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def timestamps_overlap_with_skew(
    a: datetime,
    b: datetime,
    window_seconds: int = 1800,
    clock_skew_seconds: int = CLOCK_SKEW_TOLERANCE_SECONDS,
) -> bool:
    """Compare two UTC timestamps accounting for cross-provider clock drift."""
    diff = abs((normalize_utc(a) - normalize_utc(b)).total_seconds())
    return diff <= (window_seconds + max(0, clock_skew_seconds))


def prune_bounded_telemetry(
    db: Session,
    project_id: int,
    max_logs: int = MAX_LOG_ENTRIES_PER_PROJECT,
    max_traces: int = MAX_TRACES_PER_PROJECT,
    max_metric_points_per_series: int = MAX_METRIC_POINTS_PER_SERIES,
    retention_days: int = RETENTION_DAYS_DEFAULT,
) -> dict[str, int]:
    """Enforce retention age & per-project row caps on stored telemetry."""
    cutoff = utcnow_naive() - timedelta(days=retention_days)
    deleted_logs = (
        db.query(MonitoringLogEntry)
        .filter(MonitoringLogEntry.project_id == project_id, MonitoringLogEntry.logged_at < cutoff)
        .delete(synchronize_session=False)
    )
    deleted_traces = (
        db.query(MonitoringTrace)
        .filter(MonitoringTrace.project_id == project_id, MonitoringTrace.started_at < cutoff)
        .delete(synchronize_session=False)
    )
    deleted_metrics = (
        db.query(MonitoringMetricPoint)
        .filter(
            MonitoringMetricPoint.project_id == project_id,
            MonitoringMetricPoint.recorded_at < cutoff,
        )
        .delete(synchronize_session=False)
    )

    # Trim logs beyond cap (oldest removed)
    overflow_log_ids = [
        row[0]
        for row in db.query(MonitoringLogEntry.id)
        .filter(MonitoringLogEntry.project_id == project_id)
        .order_by(desc(MonitoringLogEntry.logged_at), desc(MonitoringLogEntry.id))
        .offset(max_logs)
        .all()
    ]
    if overflow_log_ids:
        deleted_logs += (
            db.query(MonitoringLogEntry)
            .filter(MonitoringLogEntry.id.in_(overflow_log_ids))
            .delete(synchronize_session=False)
        )

    # Trim traces beyond cap
    overflow_trace_ids = [
        row[0]
        for row in db.query(MonitoringTrace.id)
        .filter(MonitoringTrace.project_id == project_id)
        .order_by(desc(MonitoringTrace.started_at), desc(MonitoringTrace.id))
        .offset(max_traces)
        .all()
    ]
    if overflow_trace_ids:
        deleted_traces += (
            db.query(MonitoringTrace)
            .filter(MonitoringTrace.id.in_(overflow_trace_ids))
            .delete(synchronize_session=False)
        )

    # Trim per metric_name series beyond cap
    metric_names = [
        row[0]
        for row in db.query(MonitoringMetricPoint.metric_name)
        .filter(MonitoringMetricPoint.project_id == project_id)
        .distinct()
        .all()
    ]
    for name in metric_names:
        overflow_m_ids = [
            row[0]
            for row in db.query(MonitoringMetricPoint.id)
            .filter(
                MonitoringMetricPoint.project_id == project_id,
                MonitoringMetricPoint.metric_name == name,
            )
            .order_by(desc(MonitoringMetricPoint.recorded_at), desc(MonitoringMetricPoint.id))
            .offset(max_metric_points_per_series)
            .all()
        ]
        if overflow_m_ids:
            deleted_metrics += (
                db.query(MonitoringMetricPoint)
                .filter(MonitoringMetricPoint.id.in_(overflow_m_ids))
                .delete(synchronize_session=False)
            )

    return {
        "deleted_logs": int(deleted_logs),
        "deleted_traces": int(deleted_traces),
        "deleted_metrics": int(deleted_metrics),
    }

