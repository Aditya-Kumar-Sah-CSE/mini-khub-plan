from __future__ import annotations

import socket

import httpx

import app.api.routes.monitoring as mon_routes
from app.models.monitoring import MonitoringIncident, MonitoringMetricPoint
from app.services.monitoring.base import register_adapter
from app.services.monitoring.ssrf import validate_monitoring_url as real_validate
from app.services.monitoring.uptime_and_cloud_adapters import (
    UptimeKumaAdapter,
    parse_uptime_kuma_metrics,
    register_phase7_adapters,
)


def _public_dns(_host, _port, type=socket.SOCK_STREAM):
    return [(socket.AF_INET, type, 6, "", ("93.184.216.34", 443))]


def _make_client(handler):
    class _FakeClient:
        def __init__(self, timeout=10.0, follow_redirects=False):
            assert follow_redirects is False

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def get(self, url, headers=None, params=None):
            return handler(url)

    return _FakeClient


def _create_project(client, name: str = "Uptime App") -> int:
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "C", "category": "SaaS", "total_budget": 4000},
    )
    assert r.status_code == 201, r.text
    return r.json()["project"]["id"]


def test_parse_uptime_kuma_metrics():
    sample = """
# HELP monitor_status Monitor Status
monitor_status{monitor_name="API"} 1
monitor_response_time{monitor_name="API"} 124.5
monitor_status{monitor_name="Web"} 0
"""
    parsed = parse_uptime_kuma_metrics(sample)
    assert parsed["monitor_status"] == [1.0, 0.0]
    assert parsed["monitor_response_time"] == [124.5]


def test_uptime_kuma_down_creates_incident_recovery_resolves_and_cloud_honesty(
    client, db_session, monkeypatch
):
    monkeypatch.setattr(
        mon_routes,
        "validate_monitoring_url",
        lambda url: real_validate(url, resolver=_public_dns),
    )
    p1 = _create_project(client, "UK Alpha")

    uk_resp = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "uptime_kuma",
            "environment": "prod",
            "display_name": "Kuma Status",
            "base_url": "https://status.example.com",
            "external_project_id": "main-prod",
        },
    )
    assert uk_resp.status_code == 201, uk_resp.text
    uk_id = uk_resp.json()["id"]

    state = {"status": 0}

    def _mock_kuma(url):
        return httpx.Response(
            200,
            json={
                "uptimeList": {"1_24": 0.995},
                "heartbeatList": {
                    "1": [{"status": state["status"], "ping": 82, "msg": "Timeout" if state["status"] == 0 else "200 OK"}]
                },
            },
            request=httpx.Request("GET", url),
        )

    register_adapter(UptimeKumaAdapter(resolver=_public_dns, client_factory=_make_client(_mock_kuma)))
    try:
        # DOWN -> creates critical open uptime incident + saves real uptime_pct
        s1 = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{uk_id}/sync")
        assert s1.status_code == 200 and s1.json()["ok"] is True
        inc = db_session.query(MonitoringIncident).filter_by(project_id=p1, provider_code="uptime_kuma").one()
        assert inc.status == "open" and inc.severity == "critical"
        up_m = (
            db_session.query(MonitoringMetricPoint)
            .filter_by(project_id=p1, metric_name="uptime_pct")
            .first()
        )
        assert float(up_m.value) == 99.5

        # Recovery UP -> resolves incident honestly
        state["status"] = 1
        s2 = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{uk_id}/sync")
        assert s2.status_code == 200 and s2.json()["ok"] is True
        db_session.refresh(inc)
        assert inc.status == "resolved"
        assert inc.resolved_at is not None

        # Cloud adapters report prerequisites honestly (never fabricate metrics)
        aws_secret = "AKIA_FAKE_TEST_SECRET"
        aws_conn = client.post(
            f"/api/v1/projects/{p1}/monitoring/connections",
            json={
                "provider_code": "aws_ec2",
                "environment": "prod",
                "display_name": "AWS Prod",
                "credentials": {"api_token": aws_secret},
            },
        ).json()
        aws_sync = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{aws_conn['id']}/sync")
        assert aws_sync.status_code == 200
        assert aws_sync.json()["status"] == "pending_phase"
        assert "boto3" in aws_sync.json()["message"]
        assert aws_secret not in str(aws_sync.json())
    finally:
        register_phase7_adapters()

