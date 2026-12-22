from __future__ import annotations

import socket

import httpx

from app.core.config import settings
from app.services.monitoring.base import register_adapter
from app.services.monitoring.posthog_adapter import PostHogAdapter, register_phase6_adapters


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

        def post(self, url, headers=None, params=None, json=None):
            return handler(url, headers or {}, json or {})

    return _FakeClient


def _create_project(client, name: str = "PostHog App") -> int:
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "C", "category": "SaaS", "total_budget": 8000},
    )
    assert r.status_code == 201, r.text
    return r.json()["project"]["id"]


def test_posthog_hogql_sync_overview_isolation_and_auth(client, monkeypatch):
    p1 = _create_project(client, "PH Alpha")
    p2 = _create_project(client, "PH Beta")

    ph_secret = "phx_secret_token_never_leak"
    conn = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "posthog",
            "environment": "prod",
            "display_name": "PostHog Prod",
            "external_project_id": "42001",
            "credentials": {"api_token": ph_secret},
        },
    ).json()
    assert conn["status"] == "configured"
    assert ph_secret not in str(conn)

    def _mock_ph(url, headers, body):
        assert headers.get("Authorization") == f"Bearer {ph_secret}"
        q = ((body.get("query") or {}).get("query")) or ""
        assert q.strip().upper().startswith("SELECT")
        if "GROUP BY" in q:
            return httpx.Response(
                200,
                json={"results": [["$pageview", 540], ["checkout_completed", 38]]},
                request=httpx.Request("POST", url),
            )
        return httpx.Response(
            200,
            json={"results": [[120, 95, 210, 1840]]},
            request=httpx.Request("POST", url),
        )

    register_adapter(PostHogAdapter(resolver=_public_dns, client_factory=_make_client(_mock_ph)))
    try:
        t = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn['id']}/test")
        assert t.status_code == 200 and t.json()["ok"] is True

        s = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn['id']}/sync")
        assert s.status_code == 200 and s.json()["ok"] is True
        assert ph_secret not in str(s.json())

        a = client.get(f"/api/v1/projects/{p1}/monitoring/analytics?env=prod")
        assert a.status_code == 200
        latest = a.json()["latest"]
        assert latest["visitors"] == 120
        assert latest["active_users"] == 95
        assert latest["sessions"] == 210
        assert latest["total_events"] == 1840
        assert latest["top_events"][0] == {"event": "$pageview", "count": 540}

        ov = client.get(f"/api/v1/projects/{p1}/monitoring/overview?range=24h&env=all").json()
        assert ov["product_analytics"]["active_users"] == 95
        assert ov["metrics"]["active_users"]["value"] == 95.0

        # Cross-project isolation
        assert client.get(f"/api/v1/projects/{p2}/monitoring/analytics").json()["latest"] is None

        # Auth gate
        monkeypatch.setattr(settings, "ADMIN_PASSWORD", "pw-ph")
        assert client.get(f"/api/v1/projects/{p1}/monitoring/analytics").status_code == 401
    finally:
        register_phase6_adapters()

