from __future__ import annotations

from datetime import datetime, timedelta, timezone
import socket
import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import SharedRateLimiter
from app.models.monitoring import (
    MonitoringLogEntry,
    MonitoringMetricPoint,
    MonitoringRateLimitBucket,
    MonitoringTrace,
    ProjectMonitoringConnection,
)
from app.services.monitoring.ssrf import (
    SSRFBlockedError,
    ssrf_safe_get_json,
    validate_monitoring_url,
)
from app.services.monitoring.time_utils import (
    CLOCK_SKEW_TOLERANCE_SECONDS,
    normalize_utc,
    prune_bounded_telemetry,
    timestamps_overlap_with_skew,
    to_iso_utc,
)


def _create_project(client, name: str = "Obs Test App") -> int:
    resp = client.post(
        "/api/v1/projects",
        json={
            "name": name,
            "client_name": "Client A",
            "category": "SaaS Application",
            "total_budget": 10000,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["project"]["id"]


def test_monitoring_capabilities_and_infra_catalog_preserved(client):
    cap_resp = client.get("/api/v1/monitoring/capabilities")
    assert cap_resp.status_code == 200, cap_resp.text
    data = cap_resp.json()

    codes = {p["provider_code"] for p in data["providers"]}
    expected_15 = {
        "grafana_cloud",
        "prometheus",
        "sentry",
        "opentelemetry",
        "loki",
        "tempo",
        "posthog",
        "uptime_kuma",
        "github",
        "vercel",
        "render",
        "railway",
        "aws_ec2",
        "gcp_cloud_run",
        "azure_app_service",
    }
    assert codes == expected_15

    otlp = data["otlp_protocols"]
    assert otlp["otlp_http_json"]["supported"] is True
    assert isinstance(otlp["otlp_http_protobuf"]["supported"], bool)
    assert otlp["otlp_grpc"]["supported"] is False

    assert data["security"]["grafana_access_mode"] == "server_side_proxy_only"
    assert data["security"]["rate_limiter"] == "shared_db_sliding_window"
    assert data["retention_policy"]["max_log_entries_per_project"] == 500
    assert data["retention_policy"]["max_traces_per_project"] == 200
    assert data["retention_policy"]["clock_skew_tolerance_seconds"] == 120

    # Confirm Infrastructure catalog still has exactly 10 service categories
    infra_resp = client.get("/api/v1/infrastructure/catalog")
    assert infra_resp.status_code == 200
    assert len(infra_resp.json()["services"]) == 10


def test_ssrf_url_and_redirect_validation(monkeypatch):
    monkeypatch.delenv("ALLOW_LOCAL_MONITORING_URLS", raising=False)

    blocked_urls = [
        "http://example.com/api",
        "https://user:pass@example.com/api",
        "https://localhost/metrics",
        "https://127.0.0.1/metrics",
        "https://10.0.0.1/api",
        "https://169.254.169.254/latest/meta-data/",
        "https://100.64.0.1/internal",
        "https://[::ffff:169.254.169.254]/latest/meta-data/",
        "ftp://example.com/file",
    ]
    for bad in blocked_urls:
        with pytest.raises(SSRFBlockedError):
            validate_monitoring_url(bad)

    def _dns_to_private(_host, _port, type=socket.SOCK_STREAM):
        return [(socket.AF_INET, type, 6, "", ("10.20.30.40", 443))]

    with pytest.raises(SSRFBlockedError):
        validate_monitoring_url("https://rebind.attacker.example/query", resolver=_dns_to_private)

    def _dns_to_public(_host, _port, type=socket.SOCK_STREAM):
        return [(socket.AF_INET, type, 6, "", ("93.184.216.34", 443))]

    assert (
        validate_monitoring_url("https://metrics.example.com/api", resolver=_dns_to_public)
        == "https://metrics.example.com/api"
    )

    # Redirect hop to AWS IMDS 169.254.169.254 must be blocked
    class _FakeClient:
        def __init__(self, timeout, follow_redirects):
            assert follow_redirects is False

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def get(self, url, headers=None, params=None):
            return httpx.Response(
                status_code=302,
                headers={"location": "https://169.254.169.254/latest/meta-data/"},
                request=httpx.Request("GET", url),
            )

    with pytest.raises(SSRFBlockedError):
        ssrf_safe_get_json(
            "https://metrics.example.com/api",
            resolver=_dns_to_public,
            client_factory=_FakeClient,
        )


def test_shared_rate_limiter_persists_in_db_and_returns_429(db_session: Session):
    limiter = SharedRateLimiter(window_seconds=60)
    limiter.check(db_session, "test_bucket", max_requests=2)
    limiter.check(db_session, "test_bucket", max_requests=2)

    persisted = (
        db_session.query(MonitoringRateLimitBucket)
        .filter(MonitoringRateLimitBucket.bucket_key == "test_bucket")
        .count()
    )
    assert persisted == 2

    with pytest.raises(HTTPException) as exc_info:
        limiter.check(db_session, "test_bucket", max_requests=2)
    assert exc_info.value.status_code == 429


def test_utc_normalization_clock_skew_and_bounded_retention(db_session: Session):
    ist = timezone(timedelta(hours=5, minutes=30))
    aware_dt = datetime(2026, 12, 22, 15, 30, 0, tzinfo=ist)
    utc_naive = normalize_utc(aware_dt)
    assert utc_naive == datetime(2026, 12, 22, 10, 0, 0)
    assert to_iso_utc(utc_naive) == "2026-12-22T10:00:00Z"
    assert normalize_utc("2026-12-22T10:00:00Z") == utc_naive

    t1 = datetime(2026, 12, 22, 10, 0, 0)
    t2 = t1 + timedelta(seconds=1800 + CLOCK_SKEW_TOLERANCE_SECONDS - 5)
    t3 = t1 + timedelta(seconds=1800 + CLOCK_SKEW_TOLERANCE_SECONDS + 30)
    assert timestamps_overlap_with_skew(t1, t2, window_seconds=1800) is True
    assert timestamps_overlap_with_skew(t1, t3, window_seconds=1800) is False

    # Seed client + project + connection directly to test bounded pruning
    from app.models.client import Client
    from app.models.project import Project

    cli = Client(name="Retention Client")
    db_session.add(cli)
    db_session.flush()
    proj = Project(name="Retention Test", client_id=cli.id, category="SaaS")
    db_session.add(proj)
    db_session.flush()
    conn = ProjectMonitoringConnection(
        project_id=proj.id,
        provider_code="prometheus",
        display_name="Prom",
    )
    db_session.add(conn)
    db_session.flush()

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for i in range(6):
        db_session.add(
            MonitoringLogEntry(
                project_id=proj.id,
                connection_id=conn.id,
                provider_code="loki",
                message=f"log {i}",
                logged_at=now - timedelta(minutes=i),
            )
        )
    for i in range(5):
        db_session.add(
            MonitoringTrace(
                project_id=proj.id,
                connection_id=conn.id,
                provider_code="tempo",
                trace_id=f"tid-{i}",
                started_at=now - timedelta(minutes=i),
            )
        )
    for i in range(4):
        db_session.add(
            MonitoringMetricPoint(
                project_id=proj.id,
                connection_id=conn.id,
                provider_code="prometheus",
                metric_name="cpu_pct",
                value=10 + i,
                recorded_at=now - timedelta(minutes=i),
            )
        )
    # Add 1 stale log beyond retention window
    db_session.add(
        MonitoringLogEntry(
            project_id=proj.id,
            connection_id=conn.id,
            provider_code="loki",
            message="stale",
            logged_at=now - timedelta(days=45),
        )
    )
    db_session.commit()

    stats = prune_bounded_telemetry(
        db_session,
        proj.id,
        max_logs=3,
        max_traces=2,
        max_metric_points_per_series=2,
        retention_days=30,
    )
    db_session.commit()
    assert stats["deleted_logs"] == 4
    assert stats["deleted_traces"] == 3
    assert stats["deleted_metrics"] == 2
    assert db_session.query(MonitoringLogEntry).filter_by(project_id=proj.id).count() == 3
    assert db_session.query(MonitoringTrace).filter_by(project_id=proj.id).count() == 2
    assert db_session.query(MonitoringMetricPoint).filter_by(project_id=proj.id).count() == 2


def test_connection_crud_secrets_otel_tokens_isolation_and_auth(client, db_session, monkeypatch):
    monkeypatch.delenv("ALLOW_LOCAL_MONITORING_URLS", raising=False)
    p1 = _create_project(client, "Alpha")
    p2 = _create_project(client, "Beta")

    # Overview starts honestly empty (no dummy metrics)
    ov_empty = client.get(f"/api/v1/projects/{p1}/monitoring/overview?range=24h&env=all")
    assert ov_empty.status_code == 200
    assert ov_empty.json()["health_status"] == "no_sources"
    assert ov_empty.json()["metrics"] == {}

    # Reject SSRF base_url with 400
    bad_conn = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "prometheus",
            "environment": "prod",
            "display_name": "Evil Prom",
            "base_url": "https://169.254.169.254/latest/meta-data/",
        },
    )
    assert bad_conn.status_code == 400
    assert "SSRF" in bad_conn.json()["detail"]

    # Create Sentry connection with secret token -> must NOT leak plaintext or ciphertext
    secret_val = "sntrys_super_secret_token_xyz"
    create_s = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "sentry",
            "environment": "prod",
            "display_name": "Sentry Prod",
            "external_org": "acme",
            "external_project_id": "alpha-web",
            "credentials": {"auth_token": secret_val},
        },
    )
    assert create_s.status_code == 201, create_s.text
    s_body = create_s.json()
    assert s_body["credentials_configured"] is True
    assert s_body["status"] == "pending_phase"
    assert secret_val not in str(s_body)
    assert "encrypted_credentials" not in s_body

    # Stored encrypted in DB (not plaintext)
    stored_s = db_session.query(ProjectMonitoringConnection).filter_by(id=s_body["id"]).one()
    assert stored_s.encrypted_credentials is not None
    assert secret_val not in stored_s.encrypted_credentials

    # Test Sentry connection -> honest pending_phase status
    t_s = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{s_body['id']}/test")
    assert t_s.status_code == 200
    assert t_s.json()["ok"] is True
    assert t_s.json()["status"] == "pending_phase"

    # Overview now reports awaiting_data (no fabricated metrics!)
    ov_after = client.get(f"/api/v1/projects/{p1}/monitoring/overview?range=24h&env=all")
    assert ov_after.status_code == 200
    assert ov_after.json()["health_status"] == "awaiting_data"
    assert all(v is None for v in ov_after.json()["metrics"].values())

    # Create OpenTelemetry connection -> one-time token generated & hashed
    create_o = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "opentelemetry",
            "environment": "prod",
            "display_name": "OTel Backend",
            "service_name": "api-server",
        },
    )
    assert create_o.status_code == 201, create_o.text
    o_body = create_o.json()
    raw1 = o_body["newly_generated_ingest_token"]
    assert raw1.startswith("bf_otel_")
    assert o_body["has_active_ingest_token"] is True

    # GET list never exposes raw token again
    list_p1 = client.get(f"/api/v1/projects/{p1}/monitoring/connections").json()["items"]
    assert raw1 not in str(list_p1)
    assert secret_val not in str(list_p1)

    # Rotate & revoke ingest token
    rot = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{o_body['id']}/rotate-ingest-token")
    assert rot.status_code == 200
    raw2 = rot.json()["newly_generated_ingest_token"]
    assert raw2 != raw1

    rev = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{o_body['id']}/revoke-ingest-token")
    assert rev.status_code == 200
    assert rev.json()["has_active_ingest_token"] is False

    # Testing revoked OTel connection reports not_configured honestly
    t_rev = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{o_body['id']}/test")
    assert t_rev.status_code == 200
    assert t_rev.json()["ok"] is False
    assert t_rev.json()["status"] == "not_configured"

    # Cross-project isolation: project 2 cannot access project 1's connection
    assert client.post(f"/api/v1/projects/{p2}/monitoring/connections/{s_body['id']}/test").status_code == 404
    assert client.delete(f"/api/v1/projects/{p2}/monitoring/connections/{s_body['id']}").status_code == 404

    # Delete succeeds on owning project
    assert client.delete(f"/api/v1/projects/{p1}/monitoring/connections/{o_body['id']}").status_code == 204

    # Auth gate when ADMIN_PASSWORD is enabled
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "super-secret-pw")
    assert client.get("/api/v1/monitoring/capabilities").status_code == 401
    assert client.get(f"/api/v1/projects/{p1}/monitoring/overview").status_code == 401

    # Confirm project budget remained untouched
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", None)
    p1_detail = client.get(f"/api/v1/projects/{p1}").json()
    assert float(p1_detail["project"]["total_budget"]) == 10000.0
