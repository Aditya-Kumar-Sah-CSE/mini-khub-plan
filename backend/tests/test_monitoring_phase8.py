from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.core.config import settings
from app.models.monitoring import (
    MonitoringDeployment,
    MonitoringIncident,
    MonitoringTrace,
    ProjectMonitoringConnection,
)


def _create_project(client, name: str = "Corr App") -> int:
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "C", "category": "SaaS", "total_budget": 10000},
    )
    assert r.status_code == 201, r.text
    return r.json()["project"]["id"]


def test_cross_platform_correlation_clock_skew_sampling_and_negative_case(client, db_session, monkeypatch):
    p1 = _create_project(client, "Corr Alpha")
    p2 = _create_project(client, "Corr Beta")

    c_dep = ProjectMonitoringConnection(
        project_id=p1, provider_code="render", environment="prod", display_name="Render"
    )
    c_inc = ProjectMonitoringConnection(
        project_id=p1, provider_code="sentry", environment="prod", display_name="Sentry"
    )
    c_uk = ProjectMonitoringConnection(
        project_id=p1, provider_code="uptime_kuma", environment="prod", display_name="Kuma"
    )
    c_tr = ProjectMonitoringConnection(
        project_id=p1, provider_code="opentelemetry", environment="prod", display_name="OTel"
    )
    db_session.add_all([c_dep, c_inc, c_uk, c_tr])
    db_session.flush()

    base = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=1)
    # Deployment v4.0.0
    db_session.add(
        MonitoringDeployment(
            project_id=p1,
            connection_id=c_dep.id,
            provider_code="render",
            environment="prod",
            external_deploy_id="dep-1",
            commit_sha="1234567abcdef",
            release_tag="v4.0.0",
            status="ready",
            deployed_at=base,
        )
    )
    # Error incident 30m + 90s later (matches via 120s clock-skew tolerance AND release_tag!)
    db_session.add(
        MonitoringIncident(
            project_id=p1,
            connection_id=c_inc.id,
            provider_code="sentry",
            environment="prod",
            external_id="inc-1",
            incident_type="error",
            severity="critical",
            status="open",
            title="Checkout 500 error",
            release_tag="v4.0.0",
            first_seen_at=base + timedelta(minutes=30, seconds=90),
            last_seen_at=base + timedelta(minutes=32),
        )
    )
    # Uptime outage overlapping error incident
    db_session.add(
        MonitoringIncident(
            project_id=p1,
            connection_id=c_uk.id,
            provider_code="uptime_kuma",
            environment="prod",
            external_id="uk-1",
            incident_type="uptime",
            severity="critical",
            status="open",
            title="API DOWN",
            first_seen_at=base + timedelta(minutes=35),
            last_seen_at=base + timedelta(minutes=36),
        )
    )
    # Sampled error trace (25% sample rate) overlapping deployment
    db_session.add(
        MonitoringTrace(
            project_id=p1,
            connection_id=c_tr.id,
            provider_code="opentelemetry",
            environment="prod",
            trace_id="trace-sampled-1",
            duration_ms=Decimal("820.00"),
            is_error=True,
            is_sampled=True,
            sample_rate=Decimal("0.2500"),
            started_at=base + timedelta(minutes=10),
        )
    )
    # Far-away incident (4 hours later, different release) -> must NOT correlate with deploy
    db_session.add(
        MonitoringIncident(
            project_id=p1,
            connection_id=c_inc.id,
            provider_code="sentry",
            environment="prod",
            external_id="inc-far",
            incident_type="error",
            severity="warning",
            status="open",
            title="Unrelated late warning",
            release_tag="v3.9.0",
            first_seen_at=base + timedelta(hours=5),
            last_seen_at=base + timedelta(hours=5),
        )
    )
    db_session.commit()

    run = client.post(f"/api/v1/projects/{p1}/monitoring/correlations/run?range=24h&env=prod")
    assert run.status_code == 200, run.text
    items = run.json()["items"]
    types = {i["correlation_type"] for i in items}
    assert "deploy_error_overlap" in types
    assert "deploy_latency_trace_overlap" in types
    assert "uptime_error_overlap" in types

    dep_err = [i for i in items if i["correlation_type"] == "deploy_error_overlap"]
    # Must NOT match inc-far
    assert len(dep_err) == 1
    assert dep_err[0]["confidence"] == "strong"
    assert "does not prove causation" in dep_err[0]["evidence_summary"]
    assert dep_err[0]["evidence"]["causation_claimed"] is False

    tr_corr = next(i for i in items if i["correlation_type"] == "deploy_latency_trace_overlap")
    assert "25%" in (tr_corr["sampling_note"] or "")

    # Cross-project isolation
    assert client.get(f"/api/v1/projects/{p2}/monitoring/correlations").json()["total"] == 0

    # Auth gate intact
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "pw-corr")
    assert client.post(f"/api/v1/projects/{p1}/monitoring/correlations/run").status_code == 401
    assert client.get(f"/api/v1/projects/{p1}/monitoring/correlations").status_code == 401

