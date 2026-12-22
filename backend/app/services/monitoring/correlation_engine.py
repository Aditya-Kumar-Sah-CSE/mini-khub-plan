"""Phase 8 deterministic cross-platform correlation engine.

Guarantees:
- Uses UTC timestamps + explicit CLOCK_SKEW_TOLERANCE_SECONDS (120s).
- Attaches exact evidence (deployment ID, commit SHA, release tag, incident ID, trace ID).
- Preserves sampling metadata (attaches sampling_note when sampled telemetry participates).
- NEVER claims causation — explicitly labels every signal as observed correlation only.
- Bounded output (max 50 correlations per project).
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.models.monitoring import (
    MonitoringCorrelation,
    MonitoringDeployment,
    MonitoringIncident,
    MonitoringTrace,
)
from app.services.monitoring.time_utils import (
    CLOCK_SKEW_TOLERANCE_SECONDS,
    timestamps_overlap_with_skew,
    to_iso_utc,
    utcnow_naive,
)

MAX_CORRELATIONS_PER_PROJECT = 50
CORRELATION_WINDOW_SECONDS = 1800  # 30 minutes
HIGH_LATENCY_THRESHOLD_MS = 500.0
_DISCLAIMER = (
    "Correlation observed based on UTC timestamp, release, or environment overlap; "
    "this does not prove causation."
)


def compute_project_correlations(
    db: Session,
    project_id: int,
    *,
    env: str = "all",
    range_hours: int = 168,
) -> list[MonitoringCorrelation]:
    """Recompute deterministic, evidence-backed correlations for a project."""
    since = utcnow_naive() - timedelta(hours=max(1, range_hours))

    dep_q = db.query(MonitoringDeployment).filter(
        MonitoringDeployment.project_id == project_id,
        MonitoringDeployment.deployed_at >= since,
    )
    inc_q = db.query(MonitoringIncident).filter(
        MonitoringIncident.project_id == project_id,
        MonitoringIncident.last_seen_at >= since,
    )
    tr_q = db.query(MonitoringTrace).filter(
        MonitoringTrace.project_id == project_id,
        MonitoringTrace.started_at >= since,
    )
    if env != "all":
        dep_q = dep_q.filter(MonitoringDeployment.environment == env)
        inc_q = inc_q.filter(MonitoringIncident.environment == env)
        tr_q = tr_q.filter(MonitoringTrace.environment == env)

    deploys = dep_q.order_by(desc(MonitoringDeployment.deployed_at)).limit(40).all()
    incidents = inc_q.order_by(desc(MonitoringIncident.last_seen_at)).limit(60).all()
    traces = tr_q.order_by(desc(MonitoringTrace.started_at)).limit(60).all()

    candidates: list[dict[str, Any]] = []

    # 1. Deployment <-> Incident overlap (time + optional release_tag + env)
    for dep in deploys:
        for inc in incidents:
            same_env = dep.environment == inc.environment
            release_match = bool(
                dep.release_tag
                and inc.release_tag
                and dep.release_tag.strip() == inc.release_tag.strip()
            )
            # Compare against incident first_seen_at or last_seen_at with clock-skew tolerance
            time_match = timestamps_overlap_with_skew(
                dep.deployed_at,
                inc.first_seen_at,
                window_seconds=CORRELATION_WINDOW_SECONDS,
                clock_skew_seconds=CLOCK_SKEW_TOLERANCE_SECONDS,
            ) or timestamps_overlap_with_skew(
                dep.deployed_at,
                inc.last_seen_at,
                window_seconds=CORRELATION_WINDOW_SECONDS,
                clock_skew_seconds=CLOCK_SKEW_TOLERANCE_SECONDS,
            )
            if not (release_match or time_match):
                continue

            if release_match and same_env and time_match:
                confidence = "strong"
            elif same_env and (release_match or time_match):
                confidence = "moderate"
            else:
                confidence = "weak"

            sha_part = f" (commit {dep.commit_sha[:7]})" if dep.commit_sha else ""
            rel_part = f" [release {dep.release_tag}]" if release_match else ""
            candidates.append(
                {
                    "environment": dep.environment,
                    "correlation_type": "deploy_error_overlap",
                    "confidence": confidence,
                    "title": f"{dep.provider_code} deploy{sha_part} overlaps {inc.provider_code} incident: {inc.title[:80]}",
                    "evidence_summary": (
                        f"Deploy #{dep.id} ({dep.provider_code}, env={dep.environment}, at {to_iso_utc(dep.deployed_at)})"
                        f"{rel_part} overlaps incident #{inc.id} ({inc.provider_code}, env={inc.environment}, "
                        f"seen {to_iso_utc(inc.first_seen_at)}). {_DISCLAIMER}"
                    ),
                    "evidence_json": {
                        "deployment_id": dep.id,
                        "deploy_provider": dep.provider_code,
                        "commit_sha": dep.commit_sha,
                        "release_tag": dep.release_tag,
                        "incident_id": inc.id,
                        "incident_provider": inc.provider_code,
                        "release_match": release_match,
                        "same_env": same_env,
                        "time_match": time_match,
                        "causation_claimed": False,
                    },
                    "sampling_note": None,
                    "window_start": min(dep.deployed_at, inc.first_seen_at),
                    "window_end": max(dep.deployed_at, inc.last_seen_at),
                }
            )

    # 2. Deployment <-> Error or High-Latency Trace overlap (sampling-aware!)
    for dep in deploys:
        for tr in traces:
            if dep.environment != tr.environment:
                continue
            dur_val = float(tr.duration_ms) if tr.duration_ms is not None else 0.0
            if not (tr.is_error or dur_val >= HIGH_LATENCY_THRESHOLD_MS):
                continue
            if not timestamps_overlap_with_skew(
                dep.deployed_at,
                tr.started_at,
                window_seconds=CORRELATION_WINDOW_SECONDS,
                clock_skew_seconds=CLOCK_SKEW_TOLERANCE_SECONDS,
            ):
                continue
            sampling_note: str | None = None
            if tr.is_sampled and tr.sample_rate is not None:
                pct = round(float(tr.sample_rate) * 100)
                sampling_note = (
                    f"Sampled trace telemetry ({pct}% sample rate) — observed counts reflect "
                    f"sampled traffic, not 100% of production requests."
                )
            elif tr.is_sampled:
                sampling_note = "Trace sampling active (exact sample rate not supplied by exporter)."

            candidates.append(
                {
                    "environment": dep.environment,
                    "correlation_type": "deploy_latency_trace_overlap",
                    "confidence": "moderate" if tr.is_error else "weak",
                    "title": f"{dep.provider_code} deploy overlaps {'error' if tr.is_error else 'slow'} trace {tr.trace_id[:10]}",
                    "evidence_summary": (
                        f"Deploy #{dep.id} ({dep.provider_code}, at {to_iso_utc(dep.deployed_at)}) overlaps "
                        f"trace {tr.trace_id[:16]} ({tr.provider_code}, {dur_val:.1f} ms, error={bool(tr.is_error)}, "
                        f"at {to_iso_utc(tr.started_at)}). {_DISCLAIMER}"
                    ),
                    "evidence_json": {
                        "deployment_id": dep.id,
                        "commit_sha": dep.commit_sha,
                        "trace_id": tr.trace_id,
                        "duration_ms": dur_val,
                        "is_error": bool(tr.is_error),
                        "is_sampled": bool(tr.is_sampled),
                        "sample_rate": float(tr.sample_rate) if tr.sample_rate is not None else None,
                        "causation_claimed": False,
                    },
                    "sampling_note": sampling_note,
                    "window_start": min(dep.deployed_at, tr.started_at),
                    "window_end": max(dep.deployed_at, tr.started_at),
                }
            )

    # 3. Uptime outage <-> Application error overlap
    uptime_incs = [i for i in incidents if i.incident_type == "uptime"]
    error_incs = [i for i in incidents if i.incident_type == "error"]
    for u_inc in uptime_incs:
        for e_inc in error_incs:
            if u_inc.environment != e_inc.environment:
                continue
            if not timestamps_overlap_with_skew(
                u_inc.first_seen_at,
                e_inc.first_seen_at,
                window_seconds=CORRELATION_WINDOW_SECONDS,
                clock_skew_seconds=CLOCK_SKEW_TOLERANCE_SECONDS,
            ):
                continue
            candidates.append(
                {
                    "environment": u_inc.environment,
                    "correlation_type": "uptime_error_overlap",
                    "confidence": "moderate",
                    "title": f"Uptime outage overlaps {e_inc.provider_code} error: {e_inc.title[:80]}",
                    "evidence_summary": (
                        f"Uptime incident #{u_inc.id} ({u_inc.provider_code}, at {to_iso_utc(u_inc.first_seen_at)}) "
                        f"overlaps error incident #{e_inc.id} ({e_inc.provider_code}, at {to_iso_utc(e_inc.first_seen_at)}). "
                        f"{_DISCLAIMER}"
                    ),
                    "evidence_json": {
                        "uptime_incident_id": u_inc.id,
                        "error_incident_id": e_inc.id,
                        "causation_claimed": False,
                    },
                    "sampling_note": None,
                    "window_start": min(u_inc.first_seen_at, e_inc.first_seen_at),
                    "window_end": max(u_inc.last_seen_at, e_inc.last_seen_at),
                }
            )

    # Replace stale correlations cleanly within project scope (bounded cap)
    del_q = db.query(MonitoringCorrelation).filter(MonitoringCorrelation.project_id == project_id)
    if env != "all":
        del_q = del_q.filter(MonitoringCorrelation.environment == env)
    del_q.delete(synchronize_session=False)

    created: list[MonitoringCorrelation] = []
    for c in candidates[:MAX_CORRELATIONS_PER_PROJECT]:
        row = MonitoringCorrelation(
            project_id=project_id,
            environment=c["environment"],
            correlation_type=c["correlation_type"],
            confidence=c["confidence"],
            title=c["title"][:250],
            evidence_summary=c["evidence_summary"],
            evidence_json=c["evidence_json"],
            clock_skew_tolerance_seconds=CLOCK_SKEW_TOLERANCE_SECONDS,
            sampling_note=c["sampling_note"],
            window_start=c["window_start"],
            window_end=c["window_end"],
        )
        db.add(row)
        created.append(row)

    db.flush()
    return created

