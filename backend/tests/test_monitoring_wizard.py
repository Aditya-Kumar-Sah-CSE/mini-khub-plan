from __future__ import annotations

import socket

import httpx

import app.api.routes.monitoring as mon_routes
import app.services.monitoring.discovery as disc_mod
from app.core.config import settings
from app.models.monitoring import ProjectMonitoringConnection
from app.services.monitoring.base import register_adapter
from app.services.monitoring.deploy_adapters import (
    GitHubDeployAdapter,
    register_phase2_adapters,
)
from app.services.monitoring.discovery import discover_provider_resources
from app.services.monitoring.ssrf import validate_monitoring_url as real_validate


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
            return handler("GET", url, headers or {}, params or {}, None)

        def post(self, url, headers=None, params=None, json=None):
            return handler("POST", url, headers or {}, params or {}, json)

    return _FakeClient


def _create_project(client, name: str = "Wizard App") -> int:
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "client_name": "C", "category": "SaaS", "total_budget": 10000},
    )
    assert r.status_code == 201, r.text
    return r.json()["project"]["id"]


def test_capabilities_include_6_groups_provider_specific_fields_and_safe_official_urls(client):
    resp = client.get("/api/v1/monitoring/capabilities")
    assert resp.status_code == 200, resp.text
    data = resp.json()

    groups = [g["label"] for g in data["groups"]]
    assert groups == [
        "Source Control & Deployment",
        "Error Monitoring",
        "Observability",
        "Product Analytics",
        "Uptime Monitoring",
        "Cloud Monitoring",
    ]
    by_code = {p["provider_code"]: p for p in data["providers"]}
    assert len(by_code) == 15

    # Verify provider-specific dynamic field schemas hide irrelevant fields
    gh_targets = {f["target"] for f in by_code["github"]["wizard"]["fields"]}
    assert "base_url" not in gh_targets
    assert "external_project_id" in gh_targets
    assert "credentials.api_token" in gh_targets

    vc_targets = {f["target"] for f in by_code["vercel"]["wizard"]["fields"]}
    assert "base_url" not in vc_targets
    assert "external_org" in vc_targets

    rnd_targets = {f["target"] for f in by_code["render"]["wizard"]["fields"]}
    assert "base_url" not in rnd_targets
    assert "external_org" in rnd_targets

    otel_targets = {f["target"] for f in by_code["opentelemetry"]["wizard"]["fields"]}
    assert "credentials.api_token" not in otel_targets
    assert "base_url" not in otel_targets
    assert "environment" in otel_targets

    gf_targets = {f["target"] for f in by_code["grafana_cloud"]["wizard"]["fields"]}
    assert "base_url" in gf_targets
    assert "credentials.api_token" in gf_targets

    # Verify all official URLs use HTTPS and never embed tokens in query strings
    for code, prov in by_code.items():
        wiz = prov["wizard"]
        for key in ("token_create_url", "setup_guide_url"):
            url = wiz.get(key)
            if url:
                assert url.startswith("https://"), f"{code}.{key} must be https"
                assert "token=" not in url.lower() and "key=" not in url.lower()


def test_resource_discovery_all_6_supported_providers_and_error_codes():
    secret = "tok_never_expose_in_discovery_response"

    # GitHub
    def _gh(_m, url, h, _p, _b):
        assert h["Authorization"] == f"Bearer {secret}"
        if url.endswith("/user"):
            return httpx.Response(200, json={"login": "octocat"}, request=httpx.Request("GET", url))
        return httpx.Response(
            200,
            json=[{"full_name": "octocat/demo", "private": True}],
            request=httpx.Request("GET", url),
        )

    gh = discover_provider_resources(
        "github", credentials={"api_token": secret}, resolver=_public_dns, client_factory=_make_client(_gh)
    )
    assert gh["ok"] is True and gh["account_label"] == "octocat"
    assert gh["resources"]["repos"][0]["value"] == "octocat/demo"
    assert secret not in str(gh)

    # Vercel
    def _vc(_m, url, _h, _p, _b):
        if "teams" in url:
            return httpx.Response(200, json={"teams": [{"id": "team_1", "name": "Acme"}]}, request=httpx.Request("GET", url))
        return httpx.Response(200, json={"projects": [{"id": "prj_1", "name": "web", "framework": "vite"}]}, request=httpx.Request("GET", url))

    vc = discover_provider_resources(
        "vercel", credentials={"api_token": secret}, resolver=_public_dns, client_factory=_make_client(_vc)
    )
    assert vc["ok"] is True
    assert vc["resources"]["teams"][0]["value"] == "team_1"
    assert vc["resources"]["projects"][0]["label"] == "web"

    # Render
    def _rnd(_m, url, _h, _p, _b):
        if "owners" in url:
            return httpx.Response(200, json=[{"owner": {"id": "tea-1", "name": "Studio"}}], request=httpx.Request("GET", url))
        return httpx.Response(200, json=[{"service": {"id": "srv-1", "name": "api", "type": "web_service"}}], request=httpx.Request("GET", url))

    rnd = discover_provider_resources(
        "render", credentials={"api_token": secret}, resolver=_public_dns, client_factory=_make_client(_rnd)
    )
    assert rnd["ok"] is True
    assert rnd["resources"]["workspaces"][0]["value"] == "tea-1"
    assert rnd["resources"]["services"][0]["value"] == "srv-1"

    # Railway
    def _rw(_m, url, _h, _p, _b):
        return httpx.Response(
            200,
            json={
                "data": {
                    "projects": {
                        "edges": [
                            {
                                "node": {
                                    "id": "rw-p1",
                                    "name": "worker",
                                    "environments": {"edges": [{"node": {"id": "e1", "name": "production"}}]},
                                    "services": {"edges": []},
                                }
                            }
                        ]
                    }
                }
            },
            request=httpx.Request("POST", url),
        )

    rw = discover_provider_resources(
        "railway", credentials={"api_token": secret}, resolver=_public_dns, client_factory=_make_client(_rw)
    )
    assert rw["ok"] is True
    assert rw["resources"]["projects"][0]["environments"] == ["production"]

    # Sentry
    def _snt(_m, url, _h, _p, _b):
        if url.endswith("/organizations/"):
            return httpx.Response(200, json=[{"slug": "acme", "name": "Acme"}], request=httpx.Request("GET", url))
        return httpx.Response(200, json=[{"slug": "web-app", "name": "Web App"}], request=httpx.Request("GET", url))

    snt = discover_provider_resources(
        "sentry", credentials={"api_token": secret}, resolver=_public_dns, client_factory=_make_client(_snt)
    )
    assert snt["ok"] is True
    assert snt["resources"]["orgs"][0]["value"] == "acme"
    assert snt["resources"]["projects"][0]["value"] == "web-app"

    # Grafana (token never leaked!)
    def _gf(_m, url, _h, _p, _b):
        if url.endswith("/api/datasources"):
            return httpx.Response(200, json=[{"uid": "ds1", "name": "Prom", "type": "prometheus"}], request=httpx.Request("GET", url))
        return httpx.Response(200, json=[{"uid": "d1", "title": "Main"}], request=httpx.Request("GET", url))

    gf = discover_provider_resources(
        "grafana_cloud",
        base_url="https://grafana.example.com",
        credentials={"api_token": secret},
        resolver=_public_dns,
        client_factory=_make_client(_gf),
    )
    assert gf["ok"] is True
    assert gf["resources"]["datasources"][0]["label"] == "Prom"
    assert secret not in str(gf)

    # Error classification: 401, 403, 429, SSRF, unsupported
    for code, expected_err in [(401, "auth_failed"), (403, "missing_permissions"), (429, "rate_limited")]:
        res = discover_provider_resources(
            "github",
            credentials={"api_token": secret},
            resolver=_public_dns,
            client_factory=_make_client(
                lambda _m, url, _h, _p, _b, _c=code: httpx.Response(_c, json={}, request=httpx.Request("GET", url))
            ),
        )
        assert res["ok"] is False and res["error_code"] == expected_err
        assert secret not in str(res)

    ssrf_res = discover_provider_resources(
        "grafana_cloud",
        base_url="https://169.254.169.254",
        credentials={"api_token": secret},
    )
    assert ssrf_res["ok"] is False and ssrf_res["error_code"] == "ssrf_blocked"

    ph_res = discover_provider_resources("posthog", credentials={"api_token": secret})
    assert ph_res["ok"] is False and ph_res["error_code"] == "unsupported_capability"


def test_wizard_verify_on_save_edit_token_replacement_isolation_and_auth(client, db_session, monkeypatch):
    monkeypatch.setattr(mon_routes, "validate_monitoring_url", lambda url: real_validate(url, resolver=_public_dns))
    monkeypatch.setattr(
        disc_mod,
        "discover_provider_resources",
        lambda *a, **kw: {"ok": True, "error_code": "success", "resources": {}, "account_label": "ok", "message": "ok"},
    )
    p1 = _create_project(client, "Wiz Alpha")
    p2 = _create_project(client, "Wiz Beta")

    # Missing required fields -> validation_error
    v_bad = client.post(
        f"/api/v1/projects/{p1}/monitoring/verify",
        json={"provider_code": "github", "display_name": "GH", "environment": "prod"},
    )
    assert v_bad.status_code == 200
    assert v_bad.json()["ok"] is False
    assert v_bad.json()["error_code"] == "validation_error"

    # Mock GitHub adapter for real verification tests
    mode = {"status": 401}

    def _gh_mock(_m, url, h, _p, _b):
        if mode["status"] != 200:
            return httpx.Response(mode["status"], json={}, request=httpx.Request("GET", url))
        return httpx.Response(200, json={"full_name": "acme/api"}, request=httpx.Request("GET", url))

    register_adapter(GitHubDeployAdapter(resolver=_public_dns, client_factory=_make_client(_gh_mock)))
    try:
        # 401 -> auth_failed; verify_on_save refuses to save as connected!
        v_401 = client.post(
            f"/api/v1/projects/{p1}/monitoring/verify",
            json={
                "provider_code": "github",
                "display_name": "GH",
                "external_project_id": "acme/api",
                "credentials": {"api_token": "ghp_bad"},
            },
        )
        assert v_401.json()["ok"] is False and v_401.json()["error_code"] == "auth_failed"

        refused = client.post(
            f"/api/v1/projects/{p1}/monitoring/connections",
            json={
                "provider_code": "github",
                "display_name": "GH",
                "external_project_id": "acme/api",
                "credentials": {"api_token": "ghp_bad"},
                "verify_on_save": True,
            },
        )
        assert refused.status_code == 400

        # save_as_pending saves explicitly as pending_verification (NEVER connected!)
        pend = client.post(
            f"/api/v1/projects/{p1}/monitoring/connections",
            json={
                "provider_code": "github",
                "display_name": "GH Deferred",
                "external_project_id": "acme/api",
                "credentials": {"api_token": "ghp_deferred_secret"},
                "verify_on_save": True,
                "save_as_pending": True,
            },
        )
        assert pend.status_code == 201
        assert pend.json()["status"] == "pending_verification"
        assert "ghp_deferred_secret" not in str(pend.json())

        # Valid token -> verify succeeds & save marks connected!
        mode["status"] = 200
        ok_save = client.post(
            f"/api/v1/projects/{p1}/monitoring/connections",
            json={
                "provider_code": "github",
                "display_name": "GH Verified",
                "external_project_id": "acme/api",
                "credentials": {"api_token": "ghp_good_secret_1"},
                "verify_on_save": True,
            },
        )
        assert ok_save.status_code == 201, ok_save.text
        conn_id = ok_save.json()["id"]
        assert ok_save.json()["status"] == "connected"
        assert "ghp_good_secret_1" not in str(ok_save.json())

        # Edit without token preserves encrypted secret; edit with new token replaces it
        row_before = db_session.query(ProjectMonitoringConnection).filter_by(id=conn_id).one()
        enc_before = row_before.encrypted_credentials
        upd_same = client.patch(
            f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}",
            json={"display_name": "GH Renamed", "verify_on_save": True},
        )
        assert upd_same.status_code == 200 and upd_same.json()["display_name"] == "GH Renamed"
        db_session.refresh(row_before)
        assert row_before.encrypted_credentials == enc_before

        upd_new = client.patch(
            f"/api/v1/projects/{p1}/monitoring/connections/{conn_id}",
            json={"credentials": {"api_token": "ghp_new_secret_2"}, "verify_on_save": True},
        )
        assert upd_new.status_code == 200
        assert "ghp_new_secret_2" not in str(upd_new.json())
        db_session.refresh(row_before)
        assert row_before.encrypted_credentials != enc_before

        # Cross-project isolation on verify/discover using connection_id
        iso_v = client.post(
            f"/api/v1/projects/{p2}/monitoring/verify",
            json={"provider_code": "github", "connection_id": conn_id, "display_name": "Hijack"},
        )
        assert iso_v.status_code == 404

        iso_d = client.post(
            f"/api/v1/projects/{p2}/monitoring/discover",
            json={"provider_code": "github", "connection_id": conn_id},
        )
        assert iso_d.status_code == 404

        # Auth gate
        monkeypatch.setattr(settings, "ADMIN_PASSWORD", "pw-wiz")
        assert client.post(f"/api/v1/projects/{p1}/monitoring/verify", json={"provider_code": "github"}).status_code == 401
        assert client.post(f"/api/v1/projects/{p1}/monitoring/discover", json={"provider_code": "github"}).status_code == 401
    finally:
        register_phase2_adapters()

