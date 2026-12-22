from __future__ import annotations

import socket
import time

import httpx

from app.core.config import settings
from app.models.monitoring import (
    MonitoringLogEntry,
    MonitoringMetricPoint,
    MonitoringTrace,
)
from app.services.monitoring.base import register_adapter
from app.services.monitoring.lgtm_adapters import (
    GrafanaAdapter,
    LokiAdapter,
    PrometheusAdapter,
    TempoAdapter,
    register_phase5_adapters,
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
            return handler(url, headers or {}, params or {})

    return _FakeClient


def _create_project(client, name: str = "LGTM App") -> int:
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "C", "category": "SaaS", "total_budget": 9000},
    )
    assert r.status_code == 201, r.text
    return r.json()["project"]["id"]


def test_grafana_proxy_prometheus_loki_tempo_and_security(client, db_session, monkeypatch):
    import app.api.routes.monitoring as mon_routes
    from app.services.monitoring.ssrf import validate_monitoring_url as real_validate

    monkeypatch.setattr(
        mon_routes,
        "validate_monitoring_url",
        lambda url: real_validate(url, resolver=_public_dns),
    )
    p1 = _create_project(client, "Alpha")
    p2 = _create_project(client, "Beta")

    gf_secret = "glsa_never_send_to_browser_999"
    gf_resp = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "grafana_cloud",
            "environment": "prod",
            "display_name": "Grafana Prod",
            "base_url": "https://grafana.example.com",
            "credentials": {"api_token": gf_secret},
        },
    )
    assert gf_resp.status_code == 201, gf_resp.text
    gf_conn = gf_resp.json()
    prom_conn = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "prometheus",
            "environment": "prod",
            "display_name": "Prom Prod",
            "base_url": "https://prom.example.com",
            "credentials": {"api_token": "prom_tok"},
        },
    ).json()
    loki_conn = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "loki",
            "environment": "prod",
            "display_name": "Loki Prod",
            "base_url": "https://loki.example.com",
            "external_org": "tenant-1",
            "service_name": "api",
            "credentials": {"api_token": "loki_tok"},
        },
    ).json()
    tempo_conn = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "tempo",
            "environment": "prod",
            "display_name": "Tempo Prod",
            "base_url": "https://tempo.example.com",
            "credentials": {"api_token": "tempo_tok"},
        },
    ).json()

    now_ns = str(int(time.time() * 1_000_000_000))

    def _mock_gf(url, headers, _params):
        assert headers.get("Authorization") == f"Bearer {gf_secret}"
        if url.endswith("/api/search"):
            return httpx.Response(
                200,
                json=[{"uid": "api-overview", "title": "API Latency", "folderTitle": "Backend", "tags": ["prod"]}],
                request=httpx.Request("GET", url),
            )
        return httpx.Response(
            200,
            json={"dashboard": {"title": "API Latency", "panels": [{"id": 1, "title": "p95 ms", "type": "timeseries"}]}},
            request=httpx.Request("GET", url),
        )

    def _mock_prom(url, _h, params):
        q = params.get("query", "")
        val = "42.5" if "cpu" in q else ("61.2" if "memory" in q else "100")
        return httpx.Response(
            200,
            json={"status": "success", "data": {"resultType": "vector", "result": [{"metric": {}, "value": [1700000000, val]}]}},
            request=httpx.Request("GET", url),
        )

    def _mock_loki(url, headers, _p):
        assert headers.get("X-Scope-OrgID") == "tenant-1"
        if url.endswith("/labels"):
            return httpx.Response(200, json={"status": "success", "data": ["app", "level"]}, request=httpx.Request("GET", url))
        return httpx.Response(
            200,
            json={
                "status": "success",
                "data": {
                    "result": [
                        {
                            "stream": {"app": "api", "level": "error", "trace_id": "abc123"},
                            "values": [[now_ns, "Request failed with Bearer secret_token_xyz"]],
                        }
                    ]
                },
            },
            request=httpx.Request("GET", url),
        )

    def _mock_tempo(url, _h, _p):
        return httpx.Response(
            200,
            json={"traces": [{"traceID": "t-999", "rootServiceName": "api", "rootTraceName": "POST /pay", "durationMs": 240, "startTimeUnixNano": now_ns}]},
            request=httpx.Request("GET", url),
        )

    register_adapter(GrafanaAdapter(resolver=_public_dns, client_factory=_make_client(_mock_gf)))
    register_adapter(PrometheusAdapter(resolver=_public_dns, client_factory=_make_client(_mock_prom)))
    register_adapter(LokiAdapter(resolver=_public_dns, client_factory=_make_client(_mock_loki)))
    register_adapter(TempoAdapter(resolver=_public_dns, client_factory=_make_client(_mock_tempo)))
    try:
        # Grafana server-side proxy NEVER leaks service token
        gd = client.get(f"/api/v1/projects/{p1}/monitoring/grafana/dashboards?conn_id={gf_conn['id']}")
        assert gd.status_code == 200, gd.text
        assert gd.json()["proxy_mode"] == "server_side_proxy_only"
        assert gd.json()["items"][0]["uid"] == "api-overview"
        assert gf_secret not in str(gd.json())

        gdd = client.get(f"/api/v1/projects/{p1}/monitoring/grafana/dashboards/api-overview?conn_id={gf_conn['id']}")
        assert gdd.status_code == 200
        assert gdd.json()["panel_count"] == 1
        assert gf_secret not in str(gdd.json())

        # Invalid Grafana UID rejected
        assert (
            client.get(f"/api/v1/projects/{p1}/monitoring/grafana/dashboards/../../secret?conn_id={gf_conn['id']}").status_code
            in (400, 404)
        )

        # Prometheus bounded sync + proxied instant query
        ps = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{prom_conn['id']}/sync")
        assert ps.status_code == 200 and ps.json()["metrics_saved"] == 3
        assert db_session.query(MonitoringMetricPoint).filter_by(project_id=p1, provider_code="prometheus").count() == 3

        pq = client.get(f"/api/v1/projects/{p1}/monitoring/prometheus/query?conn_id={prom_conn['id']}&query=up")
        assert pq.status_code == 200 and len(pq.json()["results"]) == 1

        # Loki bounded excerpt sync with Bearer secret redaction
        ls = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{loki_conn['id']}/sync")
        assert ls.status_code == 200 and ls.json()["logs_saved"] == 1
        log_row = db_session.query(MonitoringLogEntry).filter_by(project_id=p1, provider_code="loki").one()
        assert "secret_token_xyz" not in log_row.message
        assert "[REDACTED]" in log_row.message

        # Tempo bounded summary sync (idempotent!)
        ts1 = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{tempo_conn['id']}/sync")
        ts2 = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{tempo_conn['id']}/sync")
        assert ts1.status_code == 200 and ts2.status_code == 200
        assert db_session.query(MonitoringTrace).filter_by(project_id=p1, provider_code="tempo").count() == 1

        # Cross-project isolation
        assert client.get(f"/api/v1/projects/{p2}/monitoring/grafana/dashboards?conn_id={gf_conn['id']}").status_code == 404
        assert client.get(f"/api/v1/projects/{p2}/monitoring/prometheus/query?conn_id={prom_conn['id']}&query=up").status_code == 404

        # Auth gate intact
        monkeypatch.setattr(settings, "ADMIN_PASSWORD", "pw-lgtm")
        assert client.get(f"/api/v1/projects/{p1}/monitoring/grafana/dashboards?conn_id={gf_conn['id']}").status_code == 401
        assert client.get(f"/api/v1/projects/{p1}/monitoring/prometheus/query?conn_id={prom_conn['id']}&query=up").status_code == 401
    finally:
        register_phase5_adapters()

