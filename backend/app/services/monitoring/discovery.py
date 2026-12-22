"""Real SSRF-safe account/project/service resource discovery for monitoring providers.

Guarantees:
- Strictly read-only HTTP GET / GraphQL query calls.
- Never returns or logs credentials/tokens.
- Reuses SSRF validation (DNS resolution + private IP + redirect checks).
- Returns structured error codes so the UI distinguishes auth/permission/rate-limit/network failures.
"""

from __future__ import annotations

import socket
from typing import Any

import httpx

from app.services.monitoring.ssrf import (
    SSRFBlockedError,
    UpstreamAPIError,
    ssrf_safe_get_json,
    ssrf_safe_post_json,
    validate_monitoring_url,
)


def classify_error(exc: Exception) -> str:
    if isinstance(exc, SSRFBlockedError):
        return "ssrf_blocked"
    if isinstance(exc, UpstreamAPIError):
        if exc.status_code == 401:
            return "auth_failed"
        if exc.status_code == 403:
            return "missing_permissions"
        if exc.status_code == 404:
            return "resource_not_found"
        if exc.status_code == 429:
            return "rate_limited"
        if exc.status_code == 400:
            return "validation_error"
        return "network_error"
    return "network_error"


def _extract_token(credentials: dict[str, Any] | None) -> str | None:
    if not credentials:
        return None
    for key in ("api_token", "auth_token", "personal_api_key", "token", "access_token", "api_key"):
        v = credentials.get(key)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return None


def discover_provider_resources(
    provider_code: str,
    *,
    base_url: str | None = None,
    external_org: str | None = None,
    credentials: dict[str, Any] | None = None,
    resolver=socket.getaddrinfo,
    client_factory=httpx.Client,
) -> dict[str, Any]:
    """Query the authenticated provider API to list selectable repos/teams/projects/services/orgs."""
    code = (provider_code or "").strip().lower()
    token = _extract_token(credentials)

    if code == "opentelemetry":
        return {
            "ok": True,
            "error_code": "success",
            "account_label": "BuildFlow Built-in Receiver",
            "resources": {},
            "message": "OpenTelemetry uses BuildFlow as the receiver — no external discovery needed.",
        }

    if code not in ("github", "vercel", "render", "railway", "sentry", "grafana_cloud"):
        return {
            "ok": False,
            "error_code": "unsupported_capability",
            "account_label": None,
            "resources": {},
            "message": f"Automatic resource discovery is not supported by {code}'s API. Enter the endpoint/ID directly.",
        }

    if not token:
        return {
            "ok": False,
            "error_code": "validation_error",
            "account_label": None,
            "resources": {},
            "message": "Enter your read-only token first to load accessible resources.",
        }

    def _get(url: str, headers: dict[str, str], params: dict[str, Any] | None = None) -> Any:
        return ssrf_safe_get_json(
            url, headers=headers, params=params, resolver=resolver, client_factory=client_factory
        )

    def _post(url: str, headers: dict[str, str], body: dict[str, Any]) -> Any:
        return ssrf_safe_post_json(
            url, headers=headers, json_body=body, resolver=resolver, client_factory=client_factory
        )

    try:
        if code == "github":
            headers = {
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            }
            user = _get("https://api.github.com/user", headers=headers)
            repos_raw = _get(
                "https://api.github.com/user/repos",
                headers=headers,
                params={"per_page": 50, "sort": "updated"},
            )
            repos = [
                {
                    "value": str(r.get("full_name")),
                    "label": str(r.get("full_name")),
                    "meta": "Private" if r.get("private") else "Public",
                }
                for r in (repos_raw if isinstance(repos_raw, list) else [])[:50]
                if isinstance(r, dict) and r.get("full_name")
            ]
            login = user.get("login") if isinstance(user, dict) else None
            return {
                "ok": True,
                "error_code": "success",
                "account_label": str(login) if login else None,
                "resources": {"repos": repos},
                "message": f"Found {len(repos)} accessible GitHub repositor{'y' if len(repos) == 1 else 'ies'}.",
            }

        if code == "vercel":
            headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
            teams_resp = _get("https://api.vercel.com/v2/teams", headers=headers)
            teams_list = teams_resp.get("teams") if isinstance(teams_resp, dict) else []
            teams = [
                {"value": str(t.get("id")), "label": str(t.get("name") or t.get("slug") or t.get("id"))}
                for t in (teams_list if isinstance(teams_list, list) else [])[:30]
                if isinstance(t, dict) and t.get("id")
            ]
            proj_params: dict[str, Any] = {"limit": 50}
            if external_org and external_org.strip():
                proj_params["teamId"] = external_org.strip()
            proj_resp = _get("https://api.vercel.com/v9/projects", headers=headers, params=proj_params)
            proj_list = proj_resp.get("projects") if isinstance(proj_resp, dict) else []
            projects = [
                {
                    "value": str(p.get("id")),
                    "label": str(p.get("name") or p.get("id")),
                    "meta": str(p.get("framework") or "") or None,
                }
                for p in (proj_list if isinstance(proj_list, list) else [])[:50]
                if isinstance(p, dict) and p.get("id")
            ]
            return {
                "ok": True,
                "error_code": "success",
                "account_label": f"{len(teams)} team(s)" if teams else "Personal account",
                "resources": {"teams": teams, "projects": projects},
                "message": f"Found {len(teams)} team(s) and {len(projects)} Vercel project(s).",
            }

        if code == "render":
            headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
            owners_raw = _get("https://api.render.com/v1/owners", headers=headers, params={"limit": 20})
            workspaces = []
            for row in (owners_raw if isinstance(owners_raw, list) else [])[:20]:
                owner = row.get("owner") if isinstance(row, dict) and isinstance(row.get("owner"), dict) else row
                if isinstance(owner, dict) and owner.get("id"):
                    workspaces.append(
                        {"value": str(owner["id"]), "label": str(owner.get("name") or owner["id"])}
                    )
            svc_params: dict[str, Any] = {"limit": 50}
            if external_org and external_org.strip():
                svc_params["ownerId"] = external_org.strip()
            svcs_raw = _get("https://api.render.com/v1/services", headers=headers, params=svc_params)
            services = []
            for row in (svcs_raw if isinstance(svcs_raw, list) else [])[:50]:
                svc = row.get("service") if isinstance(row, dict) and isinstance(row.get("service"), dict) else row
                if isinstance(svc, dict) and svc.get("id"):
                    services.append(
                        {
                            "value": str(svc["id"]),
                            "label": str(svc.get("name") or svc["id"]),
                            "meta": str(svc.get("type") or "") or None,
                        }
                    )
            return {
                "ok": True,
                "error_code": "success",
                "account_label": workspaces[0]["label"] if workspaces else None,
                "resources": {"workspaces": workspaces, "services": services},
                "message": f"Found {len(workspaces)} workspace(s) and {len(services)} Render service(s).",
            }

        if code == "railway":
            headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
            query = (
                "query { projects { edges { node { id name "
                "environments { edges { node { id name } } } "
                "services { edges { node { id name } } } } } } }"
            )
            data = _post(
                "https://backboard.railway.app/graphql/v2",
                headers=headers,
                body={"query": query},
            )
            if isinstance(data, dict) and data.get("errors"):
                err_msg = str((data["errors"][0] or {}).get("message") or "Railway GraphQL error")
                return {
                    "ok": False,
                    "error_code": "auth_failed" if "auth" in err_msg.lower() else "network_error",
                    "account_label": None,
                    "resources": {},
                    "message": err_msg[:240],
                }
            edges = (((data.get("data") or {}).get("projects")) or {}).get("edges") if isinstance(data, dict) else []
            projects = []
            for edge in (edges if isinstance(edges, list) else [])[:30]:
                node = edge.get("node") if isinstance(edge, dict) else None
                if not isinstance(node, dict) or not node.get("id"):
                    continue
                envs = [
                    str((e.get("node") or {}).get("name"))
                    for e in ((node.get("environments") or {}).get("edges") or [])[:10]
                    if isinstance(e, dict) and (e.get("node") or {}).get("name")
                ]
                projects.append(
                    {
                        "value": str(node["id"]),
                        "label": str(node.get("name") or node["id"]),
                        "meta": ", ".join(envs) if envs else None,
                        "environments": envs,
                    }
                )
            return {
                "ok": True,
                "error_code": "success",
                "account_label": f"{len(projects)} project(s)",
                "resources": {"projects": projects},
                "message": f"Found {len(projects)} Railway project(s).",
            }

        if code == "sentry":
            base = validate_monitoring_url((base_url or "https://sentry.io").strip().rstrip("/"), resolver=resolver)
            headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
            orgs_raw = _get(f"{base}/api/0/organizations/", headers=headers)
            orgs = [
                {"value": str(o.get("slug")), "label": str(o.get("name") or o.get("slug"))}
                for o in (orgs_raw if isinstance(orgs_raw, list) else [])[:30]
                if isinstance(o, dict) and o.get("slug")
            ]
            target_org = (external_org or "").strip() or (orgs[0]["value"] if orgs else "")
            projects = []
            if target_org:
                projs_raw = _get(f"{base}/api/0/organizations/{target_org}/projects/", headers=headers)
                projects = [
                    {"value": str(p.get("slug")), "label": str(p.get("name") or p.get("slug"))}
                    for p in (projs_raw if isinstance(projs_raw, list) else [])[:50]
                    if isinstance(p, dict) and p.get("slug")
                ]
            return {
                "ok": True,
                "error_code": "success",
                "account_label": target_org or None,
                "resources": {"orgs": orgs, "projects": projects},
                "message": f"Found {len(orgs)} organization(s) and {len(projects)} Sentry project(s).",
            }

        if code == "grafana_cloud":
            if not base_url:
                return {
                    "ok": False,
                    "error_code": "validation_error",
                    "account_label": None,
                    "resources": {},
                    "message": "Grafana Instance URL is required.",
                }
            base = validate_monitoring_url(base_url.strip().rstrip("/"), resolver=resolver)
            headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
            ds_raw = _get(f"{base}/api/datasources", headers=headers)
            datasources = [
                {"value": str(d.get("uid") or d.get("name")), "label": str(d.get("name")), "meta": str(d.get("type") or "")}
                for d in (ds_raw if isinstance(ds_raw, list) else [])[:30]
                if isinstance(d, dict) and d.get("name")
            ]
            dash_raw = _get(f"{base}/api/search", headers=headers, params={"type": "dash-db", "limit": 20})
            dashboards = [
                {"value": str(d.get("uid")), "label": str(d.get("title") or d.get("uid"))}
                for d in (dash_raw if isinstance(dash_raw, list) else [])[:20]
                if isinstance(d, dict) and d.get("uid")
            ]
            return {
                "ok": True,
                "error_code": "success",
                "account_label": base,
                "resources": {"datasources": datasources, "dashboards": dashboards},
                "message": f"Found {len(datasources)} datasource(s) and {len(dashboards)} dashboard(s) via server-side proxy.",
            }

    except (SSRFBlockedError, UpstreamAPIError) as exc:
        return {
            "ok": False,
            "error_code": classify_error(exc),
            "account_label": None,
            "resources": {},
            "message": str(exc),
        }

    return {
        "ok": False,
        "error_code": "unsupported_capability",
        "account_label": None,
        "resources": {},
        "message": "Discovery unavailable for this provider.",
    }

