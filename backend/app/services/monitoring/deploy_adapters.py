"""Phase 2 read-only deployment monitoring adapters: GitHub, Vercel, Render, Railway.

Security & honesty guarantees:
- Strictly read-only HTTP GET / GraphQL query calls (zero mutations/deploys).
- Tokens are read from decrypted credentials dict and NEVER logged or returned.
- All outbound URLs pass validate_monitoring_url() + follow_redirects=False.
- Zero dummy or fabricated deployments/metrics — upstream failures return real status.
- Upserts are idempotent on (connection_id, external_deploy_id) with bounded caps.
"""

from __future__ import annotations

import re
import socket
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.models.monitoring import MonitoringDeployment, ProjectMonitoringConnection
from app.services.monitoring.base import (
    AdapterSyncResult,
    ConnectionTestResult,
    MonitoringAdapter,
    register_adapter,
)
from app.services.monitoring.capabilities import CAPABILITY_BY_CODE
from app.services.monitoring.ssrf import (
    SSRFBlockedError,
    UpstreamAPIError,
    ssrf_safe_get_json,
    ssrf_safe_post_json,
)
from app.services.monitoring.time_utils import normalize_utc, utcnow_naive

MAX_DEPLOYMENTS_PER_CONNECTION = 200
_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{2,160}$")

DEPLOY_PROVIDER_CODES = frozenset({"github", "vercel", "render", "railway"})


def _extract_token(credentials: dict[str, Any]) -> str | None:
    for key in ("api_token", "token", "access_token", "api_key"):
        val = credentials.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    return None


def _normalize_deploy_status(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    if val in ("success", "ready", "live", "deployed", "active", "completed"):
        return "ready"
    if val in ("failure", "failed", "error", "build_failed", "update_failed", "crashed", "pre_deploy_failed"):
        return "failed"
    if val in ("pending", "queued", "created", "waiting", "initializing", "sleeping"):
        return "queued"
    if val in ("in_progress", "building", "deploying", "build_in_progress", "update_in_progress", "pre_deploy_in_progress"):
        return "building"
    if val in ("canceled", "cancelled", "deactivated", "removed", "inactive", "skipped"):
        return "cancelled"
    return "unknown"


def _normalize_env(raw: str | None, fallback: str = "prod") -> str:
    val = (raw or "").strip().lower()
    if "prod" in val:
        return "prod"
    if "stag" in val or "preview" in val or "qa" in val:
        return "staging"
    if "dev" in val or "local" in val:
        return "dev"
    return fallback if fallback in ("prod", "staging", "dev") else "prod"


def _epoch_ms_to_utc(value: Any) -> datetime | None:
    if value is None:
        return None
    try:
        ms = float(value)
    except (TypeError, ValueError):
        return None
    if ms <= 0:
        return None
    # Handle seconds vs milliseconds defensively
    sec = ms / 1000.0 if ms > 10_000_000_000 else ms
    return datetime.fromtimestamp(sec, tz=timezone.utc).replace(tzinfo=None)


def _safe_https_url(raw: str | None) -> str | None:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if cleaned.startswith("https://"):
        return cleaned[:500]
    if not cleaned.startswith("http") and "." in cleaned and "/" not in cleaned:
        return f"https://{cleaned}"[:500]
    return None


def _upsert_deployments(
    db: Session,
    conn: ProjectMonitoringConnection,
    items: list[dict[str, Any]],
) -> int:
    """Idempotently upsert normalized deployments and enforce bounded per-connection cap."""
    saved = 0
    for item in items:
        ext_id = str(item.get("external_deploy_id") or "").strip()
        if not ext_id:
            continue
        existing = (
            db.query(MonitoringDeployment)
            .filter(
                MonitoringDeployment.connection_id == conn.id,
                MonitoringDeployment.external_deploy_id == ext_id,
            )
            .first()
        )
        deployed_at = item.get("deployed_at") or utcnow_naive()
        if existing is None:
            existing = MonitoringDeployment(
                project_id=conn.project_id,
                connection_id=conn.id,
                provider_code=conn.provider_code,
                environment=item.get("environment") or conn.environment,
                service_name=item.get("service_name") or conn.service_name,
                external_deploy_id=ext_id,
                commit_sha=(item.get("commit_sha") or None),
                commit_message=(item.get("commit_message") or None),
                branch=(item.get("branch") or None),
                release_tag=(item.get("release_tag") or None),
                status=item.get("status") or "unknown",
                url=item.get("url"),
                duration_seconds=item.get("duration_seconds"),
                deployed_at=deployed_at,
                raw_source_url=item.get("raw_source_url"),
                metadata_json=item.get("metadata_json") or {},
            )
            db.add(existing)
        else:
            existing.environment = item.get("environment") or existing.environment
            existing.service_name = item.get("service_name") or existing.service_name
            existing.commit_sha = item.get("commit_sha") or existing.commit_sha
            existing.commit_message = item.get("commit_message") or existing.commit_message
            existing.branch = item.get("branch") or existing.branch
            existing.release_tag = item.get("release_tag") or existing.release_tag
            existing.status = item.get("status") or existing.status
            existing.url = item.get("url") or existing.url
            if item.get("duration_seconds") is not None:
                existing.duration_seconds = item["duration_seconds"]
            existing.deployed_at = deployed_at
            existing.raw_source_url = item.get("raw_source_url") or existing.raw_source_url
            if item.get("metadata_json"):
                existing.metadata_json = item["metadata_json"]
        saved += 1

    db.flush()
    overflow_ids = [
        row[0]
        for row in db.query(MonitoringDeployment.id)
        .filter(MonitoringDeployment.connection_id == conn.id)
        .order_by(desc(MonitoringDeployment.deployed_at), desc(MonitoringDeployment.id))
        .offset(MAX_DEPLOYMENTS_PER_CONNECTION)
        .all()
    ]
    if overflow_ids:
        db.query(MonitoringDeployment).filter(MonitoringDeployment.id.in_(overflow_ids)).delete(
            synchronize_session=False
        )
    return saved


class _BaseDeployAdapter(MonitoringAdapter):
    def __init__(
        self,
        *,
        resolver=socket.getaddrinfo,
        client_factory=httpx.Client,
    ) -> None:
        self._resolver = resolver
        self._client_factory = client_factory

    def _get(self, url: str, headers: dict[str, str], params: dict[str, Any] | None = None) -> Any:
        return ssrf_safe_get_json(
            url,
            headers=headers,
            params=params,
            resolver=self._resolver,
            client_factory=self._client_factory,
        )

    def _post(self, url: str, headers: dict[str, str], json_body: dict[str, Any]) -> Any:
        return ssrf_safe_post_json(
            url,
            headers=headers,
            json_body=json_body,
            resolver=self._resolver,
            client_factory=self._client_factory,
        )

    def _cap(self) -> dict[str, Any]:
        return CAPABILITY_BY_CODE.get(self.provider_code, {})


class GitHubDeployAdapter(_BaseDeployAdapter):
    provider_code = "github"

    def _validate_repo(self, conn: ProjectMonitoringConnection) -> str | None:
        repo = (conn.external_project_id or "").strip().strip("/")
        if not repo or not _REPO_RE.match(repo) or ".." in repo:
            return None
        return repo

    def _headers(self, token: str) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }

    def test_connection(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> ConnectionTestResult:
        token = _extract_token(credentials)
        if not token:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="GitHub read-only token is required (deployments:read, contents:read).",
                capabilities=self._cap(),
            )
        repo = self._validate_repo(conn)
        if not repo:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Set External Project / Repo ID as 'owner/repo'.",
                capabilities=self._cap(),
            )
        try:
            data = self._get(f"https://api.github.com/repos/{repo}", headers=self._headers(token))
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        full_name = data.get("full_name") if isinstance(data, dict) else repo
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message=f"Connected to GitHub repository {full_name} (read-only).",
            capabilities=self._cap(),
        )

    def sync_to_db(
        self,
        db: Session,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        token = _extract_token(credentials)
        repo = self._validate_repo(conn)
        if not token:
            return AdapterSyncResult(status="not_configured", message="GitHub token not configured.")
        if not repo:
            return AdapterSyncResult(
                status="not_configured",
                message="External Project / Repo ID must be formatted as 'owner/repo'.",
            )

        headers = self._headers(token)
        unavailable: list[str] = ["cpu_ram, app_errors, and product_analytics are not exposed by GitHub API."]
        try:
            deploys = self._get(
                f"https://api.github.com/repos/{repo}/deployments",
                headers=headers,
                params={"per_page": 20},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        if not isinstance(deploys, list):
            return AdapterSyncResult(
                status="error",
                message="Unexpected GitHub deployments response format.",
                unavailable_reasons=unavailable,
            )

        # Optional releases lookup to tag matching commits honestly
        release_by_sha: dict[str, str] = {}
        try:
            releases = self._get(
                f"https://api.github.com/repos/{repo}/releases",
                headers=headers,
                params={"per_page": 10},
            )
            if isinstance(releases, list):
                for rel in releases:
                    if isinstance(rel, dict) and rel.get("tag_name") and rel.get("target_commitish"):
                        release_by_sha[str(rel["target_commitish"])[:40]] = str(rel["tag_name"])[:120]
        except (SSRFBlockedError, UpstreamAPIError):
            unavailable.append("Releases endpoint unavailable or restricted by token permissions.")

        normalized: list[dict[str, Any]] = []
        for idx, d in enumerate(deploys[:20]):
            if not isinstance(d, dict) or d.get("id") is None:
                continue
            dep_id = str(d["id"])
            dep_status = "unknown"
            target_url: str | None = None
            # Cap per-deployment status lookups to 10 to preserve GitHub rate limit
            if idx < 10:
                try:
                    statuses = self._get(
                        f"https://api.github.com/repos/{repo}/deployments/{dep_id}/statuses",
                        headers=headers,
                        params={"per_page": 1},
                    )
                    if isinstance(statuses, list) and statuses and isinstance(statuses[0], dict):
                        dep_status = _normalize_deploy_status(statuses[0].get("state"))
                        target_url = _safe_https_url(
                            statuses[0].get("environment_url") or statuses[0].get("log_url")
                        )
                except (SSRFBlockedError, UpstreamAPIError):
                    dep_status = "unknown"

            sha = str(d.get("sha") or "")[:80] or None
            rel_tag = release_by_sha.get(sha) if sha else None
            created_raw = d.get("created_at")
            try:
                deployed_at = normalize_utc(created_raw) if created_raw else utcnow_naive()
            except ValueError:
                deployed_at = utcnow_naive()

            normalized.append(
                {
                    "external_deploy_id": f"gh:{dep_id}",
                    "environment": _normalize_env(d.get("environment"), conn.environment),
                    "service_name": conn.service_name or repo,
                    "commit_sha": sha,
                    "commit_message": (d.get("description") or None),
                    "branch": (str(d.get("ref"))[:120] if d.get("ref") else None),
                    "release_tag": rel_tag,
                    "status": dep_status,
                    "url": target_url or _safe_https_url(f"https://github.com/{repo}/deployments"),
                    "raw_source_url": _safe_https_url(f"https://github.com/{repo}/deployments"),
                    "deployed_at": deployed_at,
                    "metadata_json": {"github_env": d.get("environment"), "creator": (d.get("creator") or {}).get("login")},
                }
            )

        count = _upsert_deployments(db, conn, normalized)
        return AdapterSyncResult(
            status="connected",
            deployments_saved=count,
            message=f"Synced {count} GitHub deployments from {repo}.",
            unavailable_reasons=unavailable,
        )


class VercelDeployAdapter(_BaseDeployAdapter):
    provider_code = "vercel"

    def _headers(self, token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    def _params(self, conn: ProjectMonitoringConnection, limit: int) -> dict[str, Any]:
        params: dict[str, Any] = {"limit": limit}
        if conn.external_project_id and conn.external_project_id.strip():
            params["projectId"] = conn.external_project_id.strip()
        if conn.external_org and conn.external_org.strip():
            params["teamId"] = conn.external_org.strip()
        return params

    def test_connection(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> ConnectionTestResult:
        token = _extract_token(credentials)
        if not token:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Vercel read-only Bearer token is required.",
                capabilities=self._cap(),
            )
        try:
            data = self._get(
                "https://api.vercel.com/v6/deployments",
                headers=self._headers(token),
                params=self._params(conn, limit=1),
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        if not isinstance(data, dict) or not isinstance(data.get("deployments"), list):
            return ConnectionTestResult(
                ok=False,
                status="error",
                message="Unexpected Vercel API response format.",
                capabilities=self._cap(),
            )
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message="Connected to Vercel deployments API (read-only).",
            capabilities=self._cap(),
        )

    def sync_to_db(
        self,
        db: Session,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        token = _extract_token(credentials)
        unavailable = ["raw_cpu_ram and Web Analytics require Vercel Pro/Log Drains; deployments API does not return them."]
        if not token:
            return AdapterSyncResult(status="not_configured", message="Vercel token not configured.")

        try:
            data = self._get(
                "https://api.vercel.com/v6/deployments",
                headers=self._headers(token),
                params=self._params(conn, limit=20),
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        deployments = data.get("deployments") if isinstance(data, dict) else None
        if not isinstance(deployments, list):
            return AdapterSyncResult(
                status="error",
                message="Unexpected Vercel deployments response format.",
                unavailable_reasons=unavailable,
            )

        normalized: list[dict[str, Any]] = []
        for d in deployments:
            if not isinstance(d, dict) or not d.get("uid"):
                continue
            meta = d.get("meta") if isinstance(d.get("meta"), dict) else {}
            created_dt = _epoch_ms_to_utc(d.get("created") or d.get("createdAt")) or utcnow_naive()
            building_ms = d.get("buildingAt")
            ready_ms = d.get("ready")
            duration_s: int | None = None
            if isinstance(building_ms, (int, float)) and isinstance(ready_ms, (int, float)) and ready_ms >= building_ms:
                duration_s = int((ready_ms - building_ms) / 1000)

            normalized.append(
                {
                    "external_deploy_id": f"vc:{d['uid']}",
                    "environment": _normalize_env(d.get("target"), conn.environment),
                    "service_name": conn.service_name or (str(d.get("name"))[:160] if d.get("name") else None),
                    "commit_sha": (str(meta.get("githubCommitSha"))[:80] if meta.get("githubCommitSha") else None),
                    "commit_message": (str(meta.get("githubCommitMessage")) if meta.get("githubCommitMessage") else None),
                    "branch": (str(meta.get("githubCommitRef"))[:120] if meta.get("githubCommitRef") else None),
                    "status": _normalize_deploy_status(d.get("state") or d.get("readyState")),
                    "url": _safe_https_url(d.get("url")),
                    "raw_source_url": _safe_https_url(d.get("inspectorUrl")),
                    "duration_seconds": duration_s,
                    "deployed_at": created_dt,
                    "metadata_json": {"target": d.get("target"), "name": d.get("name")},
                }
            )

        count = _upsert_deployments(db, conn, normalized)
        return AdapterSyncResult(
            status="connected",
            deployments_saved=count,
            message=f"Synced {count} Vercel deployments.",
            unavailable_reasons=unavailable,
        )


class RenderDeployAdapter(_BaseDeployAdapter):
    provider_code = "render"

    def _validate_service_id(self, conn: ProjectMonitoringConnection) -> str | None:
        sid = (conn.external_project_id or "").strip()
        if not sid or not _SAFE_ID_RE.match(sid):
            return None
        return sid

    def _headers(self, token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    def test_connection(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> ConnectionTestResult:
        token = _extract_token(credentials)
        if not token:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Render API key is required.",
                capabilities=self._cap(),
            )
        sid = self._validate_service_id(conn)
        if not sid:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Set External Project / Service ID to your Render service ID (e.g. srv-...).",
                capabilities=self._cap(),
            )
        try:
            data = self._get(
                f"https://api.render.com/v1/services/{sid}",
                headers=self._headers(token),
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        svc_name = data.get("name") if isinstance(data, dict) else sid
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message=f"Connected to Render service {svc_name} (read-only).",
            capabilities=self._cap(),
        )

    def sync_to_db(
        self,
        db: Session,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        token = _extract_token(credentials)
        sid = self._validate_service_id(conn)
        unavailable = ["Granular APM spans and plan-gated CPU/RAM metrics are not returned by /deploys."]
        if not token:
            return AdapterSyncResult(status="not_configured", message="Render API key not configured.")
        if not sid:
            return AdapterSyncResult(
                status="not_configured",
                message="External Project / Service ID must be a valid Render service ID.",
            )

        try:
            rows = self._get(
                f"https://api.render.com/v1/services/{sid}/deploys",
                headers=self._headers(token),
                params={"limit": 20},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        if not isinstance(rows, list):
            return AdapterSyncResult(
                status="error",
                message="Unexpected Render deploys response format.",
                unavailable_reasons=unavailable,
            )

        normalized: list[dict[str, Any]] = []
        for row in rows:
            dep = row.get("deploy") if isinstance(row, dict) and isinstance(row.get("deploy"), dict) else row
            if not isinstance(dep, dict) or not dep.get("id"):
                continue
            commit = dep.get("commit") if isinstance(dep.get("commit"), dict) else {}
            created_raw = dep.get("createdAt")
            finished_raw = dep.get("finishedAt")
            try:
                created_dt = normalize_utc(created_raw) if created_raw else utcnow_naive()
            except ValueError:
                created_dt = utcnow_naive()
            duration_s: int | None = None
            if created_raw and finished_raw:
                try:
                    fin_dt = normalize_utc(finished_raw)
                    if fin_dt >= created_dt:
                        duration_s = int((fin_dt - created_dt).total_seconds())
                except ValueError:
                    duration_s = None

            normalized.append(
                {
                    "external_deploy_id": f"rnd:{dep['id']}",
                    "environment": conn.environment,
                    "service_name": conn.service_name or sid,
                    "commit_sha": (str(commit.get("id"))[:80] if commit.get("id") else None),
                    "commit_message": (str(commit.get("message")) if commit.get("message") else None),
                    "status": _normalize_deploy_status(dep.get("status")),
                    "raw_source_url": _safe_https_url(f"https://dashboard.render.com/web/{sid}/deploys/{dep['id']}"),
                    "url": _safe_https_url(f"https://dashboard.render.com/web/{sid}/deploys/{dep['id']}"),
                    "duration_seconds": duration_s,
                    "deployed_at": created_dt,
                    "metadata_json": {"trigger": dep.get("trigger")},
                }
            )

        count = _upsert_deployments(db, conn, normalized)
        return AdapterSyncResult(
            status="connected",
            deployments_saved=count,
            message=f"Synced {count} Render deployments for service {sid}.",
            unavailable_reasons=unavailable,
        )


class RailwayDeployAdapter(_BaseDeployAdapter):
    provider_code = "railway"
    _ENDPOINT = "https://backboard.railway.app/graphql/v2"

    def _validate_project_id(self, conn: ProjectMonitoringConnection) -> str | None:
        pid = (conn.external_project_id or "").strip()
        if not pid or not _SAFE_ID_RE.match(pid):
            return None
        return pid

    def _headers(self, token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

    def test_connection(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> ConnectionTestResult:
        token = _extract_token(credentials)
        if not token:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Railway project/team Bearer token is required.",
                capabilities=self._cap(),
            )
        pid = self._validate_project_id(conn)
        if not pid:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Set External Project ID to your Railway project ID.",
                capabilities=self._cap(),
            )
        query = "query($id: String!) { project(id: $id) { id name } }"
        try:
            data = self._post(
                self._ENDPOINT,
                headers=self._headers(token),
                json_body={"query": query, "variables": {"id": pid}},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return ConnectionTestResult(ok=False, status="error", message=str(exc), capabilities=self._cap())
        if not isinstance(data, dict):
            return ConnectionTestResult(ok=False, status="error", message="Malformed Railway GraphQL response.", capabilities=self._cap())
        if data.get("errors"):
            msg = str((data["errors"][0] or {}).get("message") or "Railway GraphQL error")
            return ConnectionTestResult(ok=False, status="error", message=msg[:240], capabilities=self._cap())
        proj = ((data.get("data") or {}).get("project")) or {}
        if not proj.get("id"):
            return ConnectionTestResult(ok=False, status="error", message="Railway project not returned.", capabilities=self._cap())
        return ConnectionTestResult(
            ok=True,
            status="connected",
            message=f"Connected to Railway project {proj.get('name') or pid} (read-only GraphQL v2).",
            capabilities=self._cap(),
        )

    def sync_to_db(
        self,
        db: Session,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        token = _extract_token(credentials)
        pid = self._validate_project_id(conn)
        unavailable = ["CPU/RAM/network metrics require environmentId & serviceId and are queried in Phase 5+."]
        if not token:
            return AdapterSyncResult(status="not_configured", message="Railway token not configured.")
        if not pid:
            return AdapterSyncResult(
                status="not_configured",
                message="External Project ID must be a valid Railway project ID.",
            )

        query = (
            "query($projectId: String!, $first: Int!) { "
            "deployments(input: { projectId: $projectId }, first: $first) { "
            "edges { node { id status createdAt updatedAt url meta } } } }"
        )
        try:
            data = self._post(
                self._ENDPOINT,
                headers=self._headers(token),
                json_body={"query": query, "variables": {"projectId": pid, "first": 20}},
            )
        except (SSRFBlockedError, UpstreamAPIError) as exc:
            return AdapterSyncResult(status="error", message=str(exc), unavailable_reasons=unavailable)

        if not isinstance(data, dict):
            return AdapterSyncResult(
                status="error",
                message="Malformed Railway GraphQL response.",
                unavailable_reasons=unavailable,
            )
        if data.get("errors"):
            msg = str((data["errors"][0] or {}).get("message") or "Railway GraphQL error")
            return AdapterSyncResult(status="error", message=msg[:240], unavailable_reasons=unavailable)

        edges = (((data.get("data") or {}).get("deployments")) or {}).get("edges")
        if not isinstance(edges, list):
            return AdapterSyncResult(
                status="error",
                message="Unexpected Railway deployments GraphQL payload.",
                unavailable_reasons=unavailable,
            )

        normalized: list[dict[str, Any]] = []
        for edge in edges:
            node = edge.get("node") if isinstance(edge, dict) else None
            if not isinstance(node, dict) or not node.get("id"):
                continue
            meta = node.get("meta") if isinstance(node.get("meta"), dict) else {}
            created_raw = node.get("createdAt")
            try:
                created_dt = normalize_utc(created_raw) if created_raw else utcnow_naive()
            except ValueError:
                created_dt = utcnow_naive()
            normalized.append(
                {
                    "external_deploy_id": f"rw:{node['id']}",
                    "environment": conn.environment,
                    "service_name": conn.service_name or pid,
                    "commit_sha": (str(meta.get("commitHash"))[:80] if meta.get("commitHash") else None),
                    "commit_message": (str(meta.get("commitMessage")) if meta.get("commitMessage") else None),
                    "branch": (str(meta.get("branch"))[:120] if meta.get("branch") else None),
                    "status": _normalize_deploy_status(node.get("status")),
                    "url": _safe_https_url(node.get("url")),
                    "raw_source_url": _safe_https_url(f"https://railway.app/project/{pid}"),
                    "deployed_at": created_dt,
                    "metadata_json": {"railway_status": node.get("status")},
                }
            )

        count = _upsert_deployments(db, conn, normalized)
        return AdapterSyncResult(
            status="connected",
            deployments_saved=count,
            message=f"Synced {count} Railway deployments.",
            unavailable_reasons=unavailable,
        )


def register_phase2_adapters() -> None:
    register_adapter(GitHubDeployAdapter())
    register_adapter(VercelDeployAdapter())
    register_adapter(RenderDeployAdapter())
    register_adapter(RailwayDeployAdapter())

