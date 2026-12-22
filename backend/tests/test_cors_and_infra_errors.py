from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.main import DEV_CORS_ORIGINS, app, parse_cors_origins


def test_parse_cors_origins_forbids_wildcard_with_credentials():
    assert parse_cors_origins("*") == DEV_CORS_ORIGINS
    assert parse_cors_origins("") == DEV_CORS_ORIGINS
    assert parse_cors_origins("*, https://minikhub.vercel.app/ , http://localhost:5173/") == [
        "https://minikhub.vercel.app",
        "http://localhost:5173",
    ]


def test_health_and_cors_headers_and_options_preflight(client):
    for path in ("/health", "/api/v1/health"):
        r = client.get(path, headers={"Origin": "http://localhost:5173"})
        assert r.status_code == 200
        assert r.json() == {"status": "ok"}
        assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
        assert r.headers.get("access-control-allow-credentials") == "true"

    # Secondary loopback dev origin also allowed
    r_loop = client.get("/api/v1/health", headers={"Origin": "http://127.0.0.1:5173"})
    assert r_loop.status_code == 200
    assert r_loop.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"

    # Disallowed origin does not receive ACAO
    r_bad = client.get("/api/v1/health", headers={"Origin": "https://evil.example"})
    assert r_bad.status_code == 200
    assert r_bad.headers.get("access-control-allow-origin") is None

    # OPTIONS preflight for both failing infrastructure endpoints
    for ep in ("/api/v1/infrastructure/catalog", "/api/v1/projects/4/infrastructure"):
        opt = client.options(
            ep,
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert opt.status_code == 200, opt.text
        assert opt.headers.get("access-control-allow-origin") == "http://localhost:5173"
        assert opt.headers.get("access-control-allow-credentials") == "true"
        allow_headers = (opt.headers.get("access-control-allow-headers") or "").lower()
        assert "authorization" in allow_headers
        assert "content-type" in allow_headers


def test_missing_infra_table_returns_503_with_cors_headers(client, db_session: Session):
    # Simulate an unmigrated DB (in-memory SQLite only — never touches production)
    db_session.execute(text("DROP TABLE infrastructure_service_catalog"))
    db_session.commit()

    resp = client.get(
        "/api/v1/infrastructure/catalog",
        headers={"Origin": "http://localhost:5173"},
    )
    assert resp.status_code == 503
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert resp.headers.get("access-control-allow-credentials") == "true"
    assert "infrastructure_service_catalog" in resp.json()["detail"]
    assert "migration" in resp.json()["detail"].lower()


def test_unhandled_exception_and_auth_401_keep_cors_headers(client, monkeypatch):
    # Auth 401 keeps CORS headers intact
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "test-secret-pw")
    r_auth = client.get(
        "/api/v1/infrastructure/catalog",
        headers={"Origin": "http://localhost:5173"},
    )
    assert r_auth.status_code == 401
    assert r_auth.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert r_auth.headers.get("access-control-allow-credentials") == "true"

    # Unexpected 500 keeps CORS headers intact (CORSMiddleware sits outermost)
    route_path = "/api/v1/__test_boom"

    def _boom():
        raise RuntimeError("simulated unexpected failure")

    app.add_api_route(route_path, _boom, methods=["GET"])
    try:
        r_boom = client.get(route_path, headers={"Origin": "http://localhost:5173"})
        assert r_boom.status_code == 500
        assert r_boom.headers.get("access-control-allow-origin") == "http://localhost:5173"
        assert r_boom.headers.get("access-control-allow-credentials") == "true"
        assert r_boom.json()["detail"] == "Internal server error. Check backend server logs for details."
    finally:
        app.router.routes = [rt for rt in app.router.routes if getattr(rt, "path", None) != route_path]

