from __future__ import annotations

import socket
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.monitoring import MonitoringDeployment, ProjectMonitoringConnection
from app.services.monitoring.base import register_adapter
from app.services.monitoring.deploy_adapters import (
    GitHubDeployAdapter,
    RailwayDeployAdapter,
    RenderDeployAdapter,
    VercelDeployAdapter,
    register_phase2_adapters,
)


def _public_dns(_host, _port, type=socket.SOCK_STREAM):
    return [(socket.AF_INET, type, 6, "", ("93.184.216.34", 443))]


def _make_fake_client_factory(handler):
    class _FakeClient:
        def __init__(self, timeout=10.0, follow_redirects=False):
            assert follow_redirects is False

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def get(self, url, headers=None, params=None):
            return handler("GET", url, headers or {}, params or {}, None)

        def post(self, url, headers=None, params=None, json=None):
            return handler("POST", url, headers or {}, params or {}, json)

    return _FakeClient


def _create_project(client, name: str = "Deploy Test App") -> int:
    resp = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "Client", "category": "SaaS", "total_budget": 5000},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["project"]["id"]


def test_github_adapter_sync_idempotency_and_guards(db_session: Session):
    from app.models.client import Client
    from app.models.project import Project

    cli = Client(name="GH Client")
    db_session.add(cli)
    db_session.flush()
    proj = Project(name="GH App", client_id=cli.id, category="Web")
    db_session.add(proj)
    db_session.flush()
    conn = ProjectMonitoringConnection(
        project_id=proj.id,
        provider_code="github",
        environment="prod",
        display_name="GH Prod",
        external_project_id="acme/web-app",
        credentials_configured=True,
    )
    db_session.add(conn)
    db_session.commit()

    def _handler(_method, url, headers, params, _body):
        assert headers.get("Authorization") == "Bearer ghp_fake_token"
        if url.endswith("/repos/acme/web-app"):
            return httpx.Response(200, json={"full_name": "acme/web-app"}, request=httpx.Request("GET", url))
        if url.endswith("/deployments"):
            return httpx.Response(
                200,
                json=[
                    {
                        "id": 1001,
                        "sha": "abcdef1234567890",
                        "ref": "main",
                        "environment": "production",
                        "description": "Ship checkout",
                        "created_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                        "creator": {"login": "dev"},
                    }
                ],
                request=httpx.Request("GET", url),
            )
        if url.endswith("/deployments/1001/statuses"):
            return httpx.Response(
                200,
                json=[{"state": "success", "environment_url": "https://app.acme.example"}],
                request=httpx.Request("GET", url),
            )
        if url.endswith("/releases"):
            return httpx.Response(
                200,
                json=[{"tag_name": "v1.4.0", "target_commitish": "abcdef1234567890"}],
                request=httpx.Request("GET", url),
            )
        return httpx.Response(404, json={"message": "not found"}, request=httpx.Request("GET", url))

    adapter = GitHubDeployAdapter(resolver=_public_dns, client_factory=_make_fake_client_factory(_handler))
    res_test = adapter.test_connection(conn, {"api_token": "ghp_fake_token"})
    assert res_test.ok is True
    assert res_test.status == "connected"

    r1 = adapter.sync_to_db(db_session, conn, {"api_token": "ghp_fake_token"})
    db_session.commit()
    assert r1.status == "connected"
    assert r1.deployments_saved == 1

    # Re-sync must stay idempotent (still 1 row)
    r2 = adapter.sync_to_db(db_session, conn, {"api_token": "ghp_fake_token"})
    db_session.commit()
    assert r2.deployments_saved == 1
    rows = db_session.query(MonitoringDeployment).filter_by(connection_id=conn.id).all()
    assert len(rows) == 1
    assert rows[0].status == "ready"
    assert rows[0].release_tag == "v1.4.0"
    assert rows[0].url == "https://app.acme.example"

    # Path injection guard
    conn.external_project_id = "../etc/passwd"
    bad = adapter.sync_to_db(db_session, conn, {"api_token": "ghp_fake_token"})
    assert bad.status == "not_configured"


def test_vercel_render_and_railway_adapters_and_error_modes(db_session: Session):
    from app.models.client import Client
    from app.models.project import Project

    cli = Client(name="Multi Client")
    db_session.add(cli)
    db_session.flush()
    proj = Project(name="Multi App", client_id=cli.id, category="Web")
    db_session.add(proj)
    db_session.flush()

    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)

    # Vercel
    v_conn = ProjectMonitoringConnection(
        project_id=proj.id,
        provider_code="vercel",
        environment="prod",
        display_name="Vercel Web",
        external_project_id="prj_123",
        credentials_configured=True,
    )
    db_session.add(v_conn)
    db_session.commit()

    def _v_handler(_m, url, _h, params, _b):
        return httpx.Response(
            200,
            json={
                "deployments": [
                    {
                        "uid": "dpl_abc",
                        "name": "web",
                        "url": "web-abc.vercel.app",
                        "inspectorUrl": "https://vercel.com/team/web/dpl_abc",
                        "state": "READY",
                        "target": "production",
                        "created": now_ms,
                        "buildingAt": now_ms - 45000,
                        "ready": now_ms,
                        "meta": {
                            "githubCommitSha": "111222333444",
                            "githubCommitRef": "main",
                            "githubCommitMessage": "perf: gzip",
                        },
                    }
                ]
            },
            request=httpx.Request("GET", url),
        )

    v_adapter = VercelDeployAdapter(resolver=_public_dns, client_factory=_make_fake_client_factory(_v_handler))
    v_res = v_adapter.sync_to_db(db_session, v_conn, {"api_token": "vc_tok"})
    db_session.commit()
    assert v_res.status == "connected"
    assert v_res.deployments_saved == 1
    assert len(v_res.unavailable_reasons) >= 1
    v_dep = db_session.query(MonitoringDeployment).filter_by(connection_id=v_conn.id).one()
    assert v_dep.status == "ready"
    assert v_dep.duration_seconds == 45
    assert v_dep.url == "https://web-abc.vercel.app"

    # Render
    r_conn = ProjectMonitoringConnection(
        project_id=proj.id,
        provider_code="render",
        environment="prod",
        display_name="Render API",
        external_project_id="srv-abc123",
        credentials_configured=True,
    )
    db_session.add(r_conn)
    db_session.commit()

    def _r_handler(_m, url, _h, _p, _b):
        return httpx.Response(
            200,
            json=[
                {
                    "deploy": {
                        "id": "dep-99",
                        "status": "live",
                        "trigger": "new_commit",
                        "createdAt": "2026-12-22T10:00:00Z",
                        "finishedAt": "2026-12-22T10:02:10Z",
                        "commit": {"id": "deadbeef1234", "message": "fix: cors"},
                    }
                }
            ],
            request=httpx.Request("GET", url),
        )

    r_adapter = RenderDeployAdapter(resolver=_public_dns, client_factory=_make_fake_client_factory(_r_handler))
    r_res = r_adapter.sync_to_db(db_session, r_conn, {"api_token": "rnd_tok"})
    db_session.commit()
    assert r_res.status == "connected"
    r_dep = db_session.query(MonitoringDeployment).filter_by(connection_id=r_conn.id).one()
    assert r_dep.status == "ready"
    assert r_dep.duration_seconds == 130

    # Railway (success + GraphQL errors + 429 Retry-After)
    rw_conn = ProjectMonitoringConnection(
        project_id=proj.id,
        provider_code="railway",
        environment="staging",
        display_name="Railway Worker",
        external_project_id="rw-proj-1",
        credentials_configured=True,
    )
    db_session.add(rw_conn)
    db_session.commit()

    def _rw_ok(method, url, _h, _p, body: Any):
        assert method == "POST"
        assert "mutation" not in (body.get("query") or "").lower()
        return httpx.Response(
            200,
            json={
                "data": {
                    "deployments": {
                        "edges": [
                            {
                                "node": {
                                    "id": "rw-dep-7",
                                    "status": "FAILED",
                                    "createdAt": now_iso,
                                    "url": "https://worker.up.railway.app",
                                    "meta": {"commitHash": "999888777", "branch": "feat/x"},
                                }
                            }
                        ]
                    }
                }
            },
            request=httpx.Request("POST", url),
        )

    rw_adapter = RailwayDeployAdapter(resolver=_public_dns, client_factory=_make_fake_client_factory(_rw_ok))
    rw_res = rw_adapter.sync_to_db(db_session, rw_conn, {"api_token": "rw_tok"})
    db_session.commit()
    assert rw_res.status == "connected"
    rw_dep = db_session.query(MonitoringDeployment).filter_by(connection_id=rw_conn.id).one()
    assert rw_dep.status == "failed"

    # GraphQL error payload
    def _rw_err(_m, url, _h, _p, _b):
        return httpx.Response(200, json={"errors": [{"message": "Not authorized"}]}, request=httpx.Request("POST", url))

    rw_err_res = RailwayDeployAdapter(
        resolver=_public_dns, client_factory=_make_fake_client_factory(_rw_err)
    ).sync_to_db(db_session, rw_conn, {"api_token": "bad"})
    assert rw_err_res.status == "error"
    assert "Not authorized" in rw_err_res.message

    # Upstream 401, 429 Retry-After, and malformed JSON
    for code, extra_headers, expected_substr in [
        (401, {}, "401"),
        (429, {"Retry-After": "30"}, "429"),
    ]:
        def _err_handler(_m, url, _h, _p, _b, _c=code, _eh=extra_headers):
            return httpx.Response(_c, headers=_eh, json={"error": "nope"}, request=httpx.Request("GET", url))

        res = VercelDeployAdapter(
            resolver=_public_dns, client_factory=_make_fake_client_factory(_err_handler)
        ).sync_to_db(db_session, v_conn, {"api_token": "secret_should_not_leak"})
        assert res.status == "error"
        assert expected_substr in res.message
        assert "secret_should_not_leak" not in res.message

    def _bad_json(_m, url, _h, _p, _b):
        return httpx.Response(200, text="<html>not json</html>", request=httpx.Request("GET", url))

    bad_res = VercelDeployAdapter(
        resolver=_public_dns, client_factory=_make_fake_client_factory(_bad_json)
    ).sync_to_db(db_session, v_conn, {"api_token": "tok"})
    assert bad_res.status == "error"
    assert "malformed JSON" in bad_res.message


def test_sync_and_deployments_endpoints_isolation_auth_and_overview(client, monkeypatch):
    p1 = _create_project(client, "Prod Alpha")
    p2 = _create_project(client, "Prod Beta")

    secret = "rnd_live_secret_token_never_expose"
    create_resp = client.post(
        f"/api/v1/projects/{p1}/monitoring/connections",
        json={
            "provider_code": "render",
            "environment": "prod",
            "display_name": "Render Prod API",
            "external_project_id": "srv-alpha01",
            "credentials": {"api_token": secret},
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    conn_id = create_resp.json()["id"]
    assert create_resp.json()["status"] == "configured"
    assert secret not in str(create_resp.json())

    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    def _mock_render(_m, url, headers, _p, _b):
        assert headers.get("Authorization") == f"Bearer {secret}"
        return httpx.Response(
            200,
            json=[
                {
                    "deploy": {
                        "id": "dep-live-1",
                        "status": "live",
                        "createdAt": now_iso,
                        "finishedAt": now_iso,
                        "commit": {"id": "aaaabbbbcccc", "message": "release: v2"},
                    }
                }
            ],
            request=httpx.Request("GET", url),
        )

    register_adapter(RenderDeployAdapter(resolver=_public_dns, client_factory=_make_fake_client_factory(_mock_render)))
    try:
        sync_resp = client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}/sync")
        assert sync_resp.status_code == 200, sync_resp.text
        s_json = sync_resp.json()
        assert s_json["ok"] is True
        assert s_json["deployments_saved"] == 1
        assert secret not in str(s_json)

        # GET deployments scoped to p1
        dep_resp = client.get(f"/api/v1/projects/{p1}/monitoring/deployments?range=24h&env=prod&provider=render")
        assert dep_resp.status_code == 200
        d_json = dep_resp.json()
        assert d_json["total"] == 1
        assert d_json["items"][0]["commit_sha"] == "aaaabbbbcccc"
        assert d_json["items"][0]["status"] == "ready"
        assert secret not in str(d_json)

        # Overview now reflects real latest deployment (no dummy metrics!)
        ov = client.get(f"/api/v1/projects/{p1}/monitoring/overview?range=24h&env=all").json()
        assert ov["health_status"] == "healthy"
        assert ov["deployments_count"] == 1
        assert ov["latest_deployment"]["commit_sha"] == "aaaabbbbcccc"
        assert ov["metrics"]["cpu_pct"] is None

        # Cross-project isolation
        assert client.post(f"/api/v1/projects/{p2}/monitoring/connections/{conn_id}/sync").status_code == 404
        assert client.get(f"/api/v1/projects/{p2}/monitoring/deployments").json()["total"] == 0

        # Auth gate intact
        monkeypatch.setattr(settings, "ADMIN_PASSWORD", "pw-123")
        assert client.get(f"/api/v1/projects/{p1}/monitoring/deployments").status_code == 401
        assert client.post(f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}/sync").status_code == 401
    finally:
        # Restore standard adapter registration so tests never leak mocks
        register_phase2_adapters()

