from __future__ import annotations

from datetime import datetime, timezone

from app.core.config import settings
from app.services.monitoring.otel_ingest import MAX_OTLP_PAYLOAD_BYTES


def _create_project(client, name: str = "OTel Test App") -> int:
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "C", "category": "SaaS", "total_budget": 15000},
    )
    assert r.status_code == 201, r.text
    return r.json()["project"]["id"]


def test_otlp_ingest_auth_protobuf_size_scrubbing_and_queries(client, monkeypatch):
    p1 = _create_project(client, "OTel Alpha")
    p2 = _create_project(client, "OTel Beta")

    # Create OTel connection & obtain one-time ingest token
    conn_resp = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "opentelemetry",
            "environment": "prod",
            "display_name": "Alpha Backend",
            "service_name": "alpha-api",
        },
    )
    assert conn_resp.status_code == 201, conn_resp.text
    conn_id = conn_resp.json()["id"]
    raw_token = conn_resp.json()["newly_generated_ingest_token"]

    # Invalid / unknown tokens rejected with 401
    assert client.post("/api/v1/monitoring/ingest/otel/bad/v1/traces", json={}).status_code == 401
    assert (
        client.post(
            "/api/v1/monitoring/ingest/otel/bf_otel_unknown_token_123456/v1/traces",
            json={},
        ).status_code
        == 401
    )

    # Protobuf honestly returns 415 with JSON guidance
    pb = client.post(
        f"/api/v1/monitoring/ingest/otel/{raw_token}/v1/traces",
        content=b"\x0a\x02",
        headers={"Content-Type": "application/x-protobuf"},
    )
    assert pb.status_code == 415
    assert "JSON" in pb.json()["detail"]

    # Oversized payload rejected with 413
    too_big = b"{" + (b" " * (MAX_OTLP_PAYLOAD_BYTES + 10)) + b"}"
    big_resp = client.post(
        f"/api/v1/monitoring/ingest/otel/{raw_token}/v1/logs",
        content=too_big,
        headers={"Content-Type": "application/json"},
    )
    assert big_resp.status_code == 413

    # Real OTLP/HTTP JSON traces (root HTTP span + child DB span, with secret header attr)
    now_ns = int(datetime.now(timezone.utc).timestamp() * 1_000_000_000)
    traces_payload = {
        "resourceSpans": [
            {
                "resource": {
                    "attributes": [{"key": "service.name", "value": {"stringValue": "alpha-api"}}]
                },
                "scopeSpans": [
                    {
                        "spans": [
                            {
                                "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
                                "spanId": "00f067aa0ba902b7",
                                "name": "GET /api/v1/orders",
                                "startTimeUnixNano": str(now_ns),
                                "endTimeUnixNano": str(now_ns + 180_000_000),
                                "status": {"code": 2},
                                "attributes": [
                                    {"key": "http.request.method", "value": {"stringValue": "GET"}},
                                    {"key": "http.route", "value": {"stringValue": "/api/v1/orders"}},
                                    {"key": "http.response.status_code", "value": {"intValue": 500}},
                                    {"key": "sample.rate", "value": {"doubleValue": 0.25}},
                                    {"key": "authorization", "value": {"stringValue": "Bearer super-secret-jwt"}},
                                ],
                            },
                            {
                                "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
                                "spanId": "1111222233334444",
                                "parentSpanId": "00f067aa0ba902b7",
                                "name": "SELECT orders",
                                "startTimeUnixNano": str(now_ns + 10_000_000),
                                "endTimeUnixNano": str(now_ns + 65_000_000),
                                "attributes": [
                                    {"key": "db.system", "value": {"stringValue": "postgresql"}},
                                    {"key": "db.statement", "value": {"stringValue": "SELECT * FROM orders"}},
                                ],
                            },
                        ]
                    }
                ],
            }
        ]
    }
    tr_ing = client.post(
        f"/api/v1/monitoring/ingest/otel/{raw_token}/v1/traces",
        json=traces_payload,
    )
    assert tr_ing.status_code == 200, tr_ing.text
    assert tr_ing.json()["traces_saved"] == 1
    assert tr_ing.json()["metrics_saved"] == 1  # real db_latency_ms metric recorded

    # Real OTLP/HTTP JSON metrics
    metrics_payload = {
        "resourceMetrics": [
            {
                "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "alpha-api"}}]},
                "scopeMetrics": [
                    {
                        "metrics": [
                            {
                                "name": "http.server.request.duration",
                                "unit": " ms",
                                "gauge": {
                                    "dataPoints": [
                                        {
                                            "timeUnixNano": str(now_ns),
                                            "asDouble": 142.5,
                                            "attributes": [{"key": "sample.rate", "value": {"doubleValue": 0.5}}],
                                        }
                                    ]
                                },
                            }
                        ]
                    }
                ],
            }
        ]
    }
    m_ing = client.post(
        f"/api/v1/monitoring/ingest/otel/{raw_token}/v1/metrics",
        json=metrics_payload,
    )
    assert m_ing.status_code == 200, m_ing.text
    assert m_ing.json()["metrics_saved"] == 1

    # Real OTLP/HTTP JSON logs with secret Bearer string + sensitive attribute
    logs_payload = {
        "resourceLogs": [
            {
                "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "alpha-api"}}]},
                "scopeLogs": [
                    {
                        "logRecords": [
                            {
                                "timeUnixNano": str(now_ns),
                                "severityText": "ERROR",
                                "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
                                "body": {"stringValue": "Auth failed for Bearer eyJhbGciOiJIUzI1NiJ9.secret"},
                                "attributes": [
                                    {"key": "cookie", "value": {"stringValue": "session=abc123"}},
                                    {"key": "user_role", "value": {"stringValue": "admin"}},
                                ],
                            }
                        ]
                    }
                ],
            }
        ]
    }
    l_ing = client.post(
        f"/api/v1/monitoring/ingest/otel/{raw_token}/v1/logs",
        json=logs_payload,
    )
    assert l_ing.status_code == 200, l_ing.text
    assert l_ing.json()["logs_saved"] == 1

    # Verify PII scrubbed & data queryable
    traces_q = client.get(f"/api/v1/projects/{p1}/monitoring/traces?range=24h&errors_only=true")
    assert traces_q.status_code == 200
    t_body = traces_q.json()
    assert t_body["total"] == 1
    tr = t_body["items"][0]
    assert tr["duration_ms"] == 180.0
    assert tr["db_duration_ms"] == 55.0
    assert tr["sample_rate"] == 0.25
    assert "super-secret-jwt" not in str(tr)
    assert "[REDACTED]" in str(tr)

    logs_q = client.get(
        f"/api/v1/projects/{p1}/monitoring/logs?range=24h&level=error&trace_id=4bf92f3577b34da6a3ce929d0e0e4736"
    )
    assert logs_q.status_code == 200
    l_body = logs_q.json()
    assert l_body["total"] == 1
    lg = l_body["items"][0]
    assert "eyJhbGciOiJIUzI1NiJ9" not in lg["message"]
    assert "session=abc123" not in str(lg["attributes"])
    assert lg["attributes"]["cookie"] == "[REDACTED]"
    assert lg["attributes"]["user_role"] == "admin"

    # Overview reflects real ingested metrics & counts
    ov = client.get(f"/api/v1/projects/{p1}/monitoring/overview?range=24h&env=all").json()
    assert ov["logs_count"] == 1
    assert ov["traces_count"] == 1
    assert ov["metrics"]["db_latency_ms"]["value"] == 55.0
    assert ov["metrics"]["api_latency_p95_ms"]["value"] == 142.5
    assert ov["metrics"]["api_latency_p95_ms"]["sample_rate"] == 0.5

    # Cross-project isolation
    assert client.get(f"/api/v1/projects/{p2}/monitoring/traces").json()["total"] == 0
    assert client.get(f"/api/v1/projects/{p2}/monitoring/logs").json()["total"] == 0

    # Revoking token blocks further ingest with 403
    assert client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}/revoke-ingest-token").status_code == 200
    rev_ing = client.post(
        f"/api/v1/monitoring/ingest/otel/{raw_token}/v1/logs",
        json=logs_payload,
    )
    assert rev_ing.status_code == 403

    # Developer auth gate blocks query routes while ingest router stays token-scoped
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "pw-otel")
    assert client.get(f"/api/v1/projects/{p1}/monitoring/traces").status_code == 401
    assert client.get(f"/api/v1/projects/{p1}/monitoring/logs").status_code == 401

