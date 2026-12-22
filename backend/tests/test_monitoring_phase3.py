from __future__ import annotations

import socket
from datetime import datetime, timezone

import httpx

from app.core.config import settings
from app.models.monitoring import MonitoringIncident
from app.models.task import Task
from app.services.monitoring.base import register_adapter
from app.services.monitoring.sentry_adapter import SentryAdapter, register_phase3_adapters


def _public_dns(_host, _port, type=socket.SOCK_STREAM):
    return [(socket.AF_INET, type, 6, "", ("93.184.216.34", 443))]


def _make_fake_client(handler):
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


def _create_project(client, name: str = "Sentry Test App") -> int:
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "C", "category": "SaaS", "total_budget": 12000},
    )
    assert r.status_code == 201, r.text
    return r.json()["project"]["id"]


def test_sentry_sync_incidents_duplicate_safe_task_isolation_and_auth(client, db_session, monkeypatch):
    p1 = _create_project(client, "Alpha")
    p2 = _create_project(client, "Beta")

    secret = "sntrys_super_secret_phase3"
    create_resp = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "sentry",
            "environment": "prod",
            "display_name": "Sentry Alpha",
            "external_org": "acme-org",
            "external_project_id": "alpha-api",
            "credentials": {"api_token": secret},
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    conn_id = create_resp.json()["id"]
    assert create_resp.json()["status"] == "configured"
    assert secret not in str(create_resp.json())

    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    def _mock_sentry(url, headers, params):
        assert headers.get("Authorization") == f"Bearer {secret}"
        if url.endswith("/api/0/projects/acme-org/alpha-api/"):
            return httpx.Response(200, json={"slug": "alpha-api"}, request=httpx.Request("GET", url))
        if url.endswith("/issues/"):
            return httpx.Response(
                200,
                json=[
                    {
                        "id": "55501",
                        "title": "ZeroDivisionError: division by zero",
                        "culprit": "app.routes.checkout",
                        "level": "fatal",
                        "status": "unresolved",
                        "count": "42",
                        "userCount": 7,
                        "firstSeen": now_iso,
                        "lastSeen": now_iso,
                        "permalink": "https://sentry.io/organizations/acme-org/issues/55501/",
                        "lastRelease": {"version": "v3.2.0"},
                        "metadata": {"value": "division by zero on invoice discount"},
                    }
                ],
                request=httpx.Request("GET", url),
            )
        return httpx.Response(404, json={}, request=httpx.Request("GET", url))

    register_adapter(SentryAdapter(resolver=_public_dns, client_factory=_make_fake_client(_mock_sentry)))
    try:
        # Test connection
        tc = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}/test")
        assert tc.status_code == 200
        assert tc.json()["ok"] is True
        assert tc.json()["status"] == "connected"

        # Sync issues
        sr = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}/sync")
        assert sr.status_code == 200, sr.text
        assert sr.json()["ok"] is True
        assert sr.json()["incidents_saved"] == 1
        assert secret not in str(sr.json())

        # GET incidents
        ir = client.get(f"/api/v1/projects/{p1}/monitoring/incidents?range=24h&env=prod&status=open&severity=critical")
        assert ir.status_code == 200
        body = ir.json()
        assert body["total"] == 1
        assert body["open_count"] == 1
        inc = body["items"][0]
        assert inc["affected_users"] == 7
        assert inc["event_count"] == 42
        assert inc["release_tag"] == "v3.2.0"

        # Overview reflects critical health from real open incident
        ov = client.get(f"/api/v1/projects/{p1}/monitoring/overview?range=24h&env=all").json()
        assert ov["health_status"] == "critical"
        assert ov["open_incidents_count"] == 1

        # Duplicate-safe Create Task
        ct1 = client.post(f"/api/v1/projects/{p1}/monitoring/incidents/{inc['id']}/create-task")
        assert ct1.status_code == 200, ct1.text
        assert ct1.json()["already_exists"] is False
        task_id = ct1.json()["task_id"]

        ct2 = client.post(f"/api/v1/projects/{p1}/monitoring/incidents/{inc['id']}/create-task")
        assert ct2.status_code == 200
        assert ct2.json()["already_exists"] is True
        assert ct2.json()["task_id"] == task_id
        assert db_session.query(Task).filter_by(project_id=p1).count() == 1

        # Re-sync must preserve linked_task_id
        sr2 = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}/sync")
        assert sr2.json()["ok"] is True
        refreshed = db_session.query(MonitoringIncident).filter_by(id=inc["id"]).one()
        assert refreshed.linked_task_id == task_id

        # Cross-project isolation
        assert client.get(f"/api/v1/projects/{p2}/monitoring/incidents").json()["total"] == 0
        assert (
            client.post(f"/api/v1/projects/{p2}/monitoring/incidents/{inc['id']}/create-task").status_code
            == 404
        )

        # Auth gate
        monkeypatch.setattr(settings, "ADMIN_PASSWORD", "pw-sec")
        assert client.get(f"/api/v1/projects/{p1}/monitoring/incidents").status_code == 401
        assert (
            client.post(f"/api/v1/projects/{p1}/monitoring/incidents/{inc['id']}/create-task").status_code
            == 401
        )
    finally:
        register_phase3_adapters()


def test_sentry_slug_injection_and_ssrf_blocked(db_session):
    from app.models.client import Client
    from app.models.project import Project
    from app.models.monitoring import ProjectMonitoringConnection

    cli = Client(name="C")
    db_session.add(cli)
    db_session.flush()
    proj = Project(name="P", client_id=cli.id, category="Web")
    db_session.add(proj)
    db_session.flush()
    conn = ProjectMonitoringConnection(
        project_id=proj.id,
        provider_code="sentry",
        display_name="Bad",
        external_org="../evil",
        external_project_id="app",
    )
    db_session.add(conn)
    db_session.commit()

    adapter = SentryAdapter(resolver=_public_dns)
    assert adapter.sync_to_db(db_session, conn, {"api_token": "tok"}).status == "not_configured"

    # SSRF base_url check
    conn.external_org = "acme"
    conn.base_url = "https://169.254.169.254"
    res = adapter.sync_to_db(db_session, conn, {"api_token": "tok"})
    assert res.status == "error"
    assert "IP" in res.message or "Blocked" in res.message

