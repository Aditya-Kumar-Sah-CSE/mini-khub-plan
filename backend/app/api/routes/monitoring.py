import json
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from app.core.rate_limit import shared_monitoring_limiter
from app.core.secrets import (
    SECRETS_MANAGER_NOTE,
    decrypt_credentials,
    encrypt_credentials,
    using_dedicated_encryption_key,
)
from app.db.migrations import seed_infrastructure
from app.db.session import get_db
from app.models.infrastructure import InfrastructureProviderCatalog
from app.models.monitoring import (
    MonitoringCorrelation,
    MonitoringDeployment,
    MonitoringIncident,
    MonitoringLogEntry,
    MonitoringMetricPoint,
    MonitoringProductAnalytics,
    MonitoringTrace,
    ProjectMonitoringConnection,
)
from app.models.task import Task, TaskPriority, TaskStatus
from app.schemas.monitoring import (
    MonitoringConnectionCreate,
    MonitoringConnectionUpdate,
    MonitoringDiscoverPayload,
    MonitoringVerifyPayload,
)
from app.services.buildflow import get_project_or_404, log_activity
from app.services.monitoring.base import (
    generate_ingest_token,
    get_adapter,
    hash_ingest_token,
)
from app.services.monitoring.capabilities import (
    CAPABILITY_BY_CODE,
    PROVIDER_CAPABILITIES,
    get_otlp_protocol_matrix,
)
from app.services.monitoring.correlation_engine import compute_project_correlations
from app.services.monitoring.deploy_adapters import (
    DEPLOY_PROVIDER_CODES,
    register_phase2_adapters,
)
from app.services.monitoring.discovery import discover_provider_resources
from app.services.monitoring.lgtm_adapters import (
    LGTM_PROVIDER_CODES,
    GrafanaAdapter,
    PrometheusAdapter,
    register_phase5_adapters,
)
from app.services.monitoring.otel_ingest import (
    MAX_OTLP_PAYLOAD_BYTES,
    ingest_otlp_logs,
    ingest_otlp_metrics,
    ingest_otlp_traces,
)
from app.services.monitoring.posthog_adapter import register_phase6_adapters
from app.services.monitoring.provider_schemas import (
    PROVIDER_GROUPS,
    validate_provider_payload,
)
from app.services.monitoring.sentry_adapter import register_phase3_adapters
from app.services.monitoring.ssrf import (
    SSRFBlockedError,
    UpstreamAPIError,
    validate_monitoring_url,
)
from app.services.monitoring.time_utils import (
    CLOCK_SKEW_TOLERANCE_SECONDS,
    MAX_LOG_ENTRIES_PER_PROJECT,
    MAX_METRIC_POINTS_PER_SERIES,
    MAX_TRACES_PER_PROJECT,
    RETENTION_DAYS_DEFAULT,
    to_iso_utc,
    utcnow_naive,
)
from app.services.monitoring.uptime_and_cloud_adapters import register_phase7_adapters

register_phase2_adapters()
register_phase3_adapters()
register_phase5_adapters()
register_phase6_adapters()
register_phase7_adapters()

INCIDENT_PROVIDER_CODES = frozenset({"sentry", "uptime_kuma", "grafana_cloud"})
ANALYTICS_PROVIDER_CODES = frozenset({"posthog"})
PHASE_READY_CODES = (
    DEPLOY_PROVIDER_CODES
    | frozenset({"sentry", "posthog", "uptime_kuma"})
    | LGTM_PROVIDER_CODES
)

router = APIRouter()
ingest_router = APIRouter()

_RANGE_HOURS = {"1h": 1, "24h": 24, "7d": 168, "30d": 720, "90d": 2160}


def _serialize_connection(conn: ProjectMonitoringConnection) -> dict[str, Any]:
    cap = CAPABILITY_BY_CODE.get(conn.provider_code, {})
    return {
        "id": conn.id,
        "project_id": conn.project_id,
        "provider_id": conn.provider_id,
        "provider_code": conn.provider_code,
        "provider_name": cap.get("name", conn.provider_code),
        "category": cap.get("category", "monitoring"),
        "environment": conn.environment,
        "display_name": conn.display_name,
        "base_url": conn.base_url,
        "external_org": conn.external_org,
        "external_project_id": conn.external_project_id,
        "service_name": conn.service_name,
        "credentials_configured": bool(conn.credentials_configured),
        "credentials_updated_at": to_iso_utc(conn.credentials_updated_at),
        "has_active_ingest_token": bool(conn.ingest_token_hash and not conn.ingest_token_revoked_at),
        "ingest_token_prefix": conn.ingest_token_prefix if not conn.ingest_token_revoked_at else None,
        "status": conn.status,
        "poll_interval_minutes": int(conn.poll_interval_minutes or 15),
        "last_sync_at": to_iso_utc(conn.last_sync_at),
        "last_error": conn.last_error,
        "capabilities": conn.capabilities_json or cap,
        "enabled": bool(conn.enabled),
        "created_at": to_iso_utc(conn.created_at),
        "updated_at": to_iso_utc(conn.updated_at),
    }


def _get_project_connection_or_404(
    db: Session, project_id: int, conn_id: int
) -> ProjectMonitoringConnection:
    get_project_or_404(db, project_id)
    conn = (
        db.query(ProjectMonitoringConnection)
        .filter(
            ProjectMonitoringConnection.id == conn_id,
            ProjectMonitoringConnection.project_id == project_id,
        )
        .first()
    )
    if conn is None:
        raise HTTPException(status_code=404, detail="Monitoring connection not found")
    return conn


def _infer_error_code(ok: bool, status_str: str, message: str) -> str:
    if ok:
        return "pending_setup" if status_str in ("pending_phase", "pending_verification") else "success"
    low = (message or "").lower()
    if "401" in low or "unauthorized" in low or "authentication" in low:
        return "auth_failed"
    if "403" in low or "permission" in low or "forbidden" in low:
        return "missing_permissions"
    if "404" in low or "not found" in low:
        return "resource_not_found"
    if "429" in low or "rate limit" in low:
        return "rate_limited"
    if "ssrf" in low or "blocked" in low or "https://" in low or "userinfo" in low:
        return "ssrf_blocked"
    if "not configured" in low or "required" in low or "must be" in low or "slug" in low or "owner/repo" in low:
        return "validation_error"
    if "timed out" in low or "connection error" in low:
        return "network_error"
    return "network_error" if status_str == "error" else "not_configured"


@router.get("/monitoring/capabilities")
def get_monitoring_capabilities(db: Session = Depends(get_db)):
    seed_infrastructure(db)
    db.commit()
    return {
        "groups": PROVIDER_GROUPS,
        "providers": PROVIDER_CAPABILITIES,
        "otlp_protocols": get_otlp_protocol_matrix(),
        "retention_policy": {
            "max_log_entries_per_project": MAX_LOG_ENTRIES_PER_PROJECT,
            "max_traces_per_project": MAX_TRACES_PER_PROJECT,
            "max_metric_points_per_series": MAX_METRIC_POINTS_PER_SERIES,
            "retention_days_default": RETENTION_DAYS_DEFAULT,
            "clock_skew_tolerance_seconds": CLOCK_SKEW_TOLERANCE_SECONDS,
        },
        "security": {
            "rate_limiter": "shared_db_sliding_window",
            "grafana_access_mode": "server_side_proxy_only",
            "dedicated_encryption_key": using_dedicated_encryption_key(),
            "secret_storage_note": SECRETS_MANAGER_NOTE,
        },
    }


@router.get("/projects/{project_id}/monitoring/connections")
def list_monitoring_connections(project_id: int, db: Session = Depends(get_db)):
    get_project_or_404(db, project_id)
    rows = (
        db.query(ProjectMonitoringConnection)
        .filter(ProjectMonitoringConnection.project_id == project_id)
        .order_by(ProjectMonitoringConnection.id.desc())
        .all()
    )
    return {"items": [_serialize_connection(c) for c in rows], "total": len(rows)}


@router.post("/projects/{project_id}/monitoring/discover")
def discover_monitoring_resources(
    project_id: int,
    payload: MonitoringDiscoverPayload,
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"mon_discover:{project_id}", max_requests=25)
    project = get_project_or_404(db, project_id)
    code = payload.provider_code.strip().lower()
    if code not in CAPABILITY_BY_CODE:
        raise HTTPException(status_code=400, detail=f"Unsupported monitoring provider: {code}")

    creds: dict[str, Any] = dict(payload.credentials or {})
    base_url = payload.base_url
    external_org = payload.external_org
    if payload.connection_id is not None:
        existing = _get_project_connection_or_404(db, project.id, payload.connection_id)
        if not base_url:
            base_url = existing.base_url
        if not external_org:
            external_org = existing.external_org
        if not creds and existing.encrypted_credentials:
            try:
                creds = decrypt_credentials(existing.encrypted_credentials)
            except ValueError as exc:
                return {
                    "ok": False,
                    "error_code": "auth_failed",
                    "account_label": None,
                    "resources": {},
                    "message": str(exc),
                }

    return discover_provider_resources(
        code,
        base_url=base_url,
        external_org=external_org,
        credentials=creds,
    )


@router.post("/projects/{project_id}/monitoring/verify")
def verify_monitoring_connection(
    project_id: int,
    payload: MonitoringVerifyPayload,
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"mon_verify:{project_id}", max_requests=25)
    project = get_project_or_404(db, project_id)
    code = payload.provider_code.strip().lower()
    cap = CAPABILITY_BY_CODE.get(code)
    if cap is None:
        raise HTTPException(status_code=400, detail=f"Unsupported monitoring provider: {code}")

    creds: dict[str, Any] = dict(payload.credentials or {})
    base_url = (payload.base_url or "").strip() or None
    external_org = (payload.external_org or "").strip() or None
    external_project_id = (payload.external_project_id or "").strip() or None
    service_name = (payload.service_name or "").strip() or None
    has_existing_creds = False

    if payload.connection_id is not None:
        existing = _get_project_connection_or_404(db, project.id, payload.connection_id)
        base_url = base_url or existing.base_url
        external_org = external_org or existing.external_org
        external_project_id = external_project_id or existing.external_project_id
        service_name = service_name or existing.service_name
        if not creds and existing.encrypted_credentials:
            try:
                creds = decrypt_credentials(existing.encrypted_credentials)
                has_existing_creds = True
            except ValueError as exc:
                return {
                    "ok": False,
                    "status": "error",
                    "error_code": "auth_failed",
                    "message": str(exc),
                    "details": {},
                }

    if code == "opentelemetry":
        return {
            "ok": True,
            "status": "connected",
            "error_code": "success",
            "message": "Ready to create OpenTelemetry connection and generate a SHA-256 hashed OTLP/HTTP JSON ingest token.",
            "details": {"protocol": "otlp/http+json"},
        }

    valid, val_err = validate_provider_payload(
        code,
        display_name=payload.display_name,
        base_url=base_url,
        external_org=external_org,
        external_project_id=external_project_id,
        credentials=creds,
        has_existing_credentials=has_existing_creds,
    )
    if not valid:
        return {
            "ok": False,
            "status": "not_configured",
            "error_code": "validation_error",
            "message": val_err or "Missing required configuration fields.",
            "details": {},
        }

    if base_url:
        try:
            validate_monitoring_url(base_url)
        except SSRFBlockedError as exc:
            return {
                "ok": False,
                "status": "error",
                "error_code": "ssrf_blocked",
                "message": f"URL rejected by SSRF guard: {exc}",
                "details": {},
            }

    transient = ProjectMonitoringConnection(
        project_id=project.id,
        provider_code=code,
        environment=payload.environment,
        display_name=payload.display_name.strip(),
        base_url=base_url,
        external_org=external_org,
        external_project_id=external_project_id,
        service_name=service_name,
        credentials_configured=bool(creds) or has_existing_creds,
    )
    adapter = get_adapter(code)
    result = adapter.test_connection(transient, creds)
    err_code = result.error_code
    if err_code == "success" and (not result.ok or result.status != "connected"):
        err_code = _infer_error_code(result.ok, result.status, result.message)
    return {
        "ok": result.ok,
        "status": "pending_verification" if result.status == "pending_phase" else result.status,
        "error_code": err_code,
        "message": result.message,
        "details": result.details or {},
        "checked_at": to_iso_utc(utcnow_naive()),
    }


@router.post(
    "/projects/{project_id}/monitoring/connections",
    status_code=status.HTTP_201_CREATED,
)
def create_monitoring_connection(
    project_id: int,
    payload: MonitoringConnectionCreate,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    seed_infrastructure(db)
    db.commit()

    code = payload.provider_code.strip().lower()
    cap = CAPABILITY_BY_CODE.get(code)
    if cap is None:
        raise HTTPException(status_code=400, detail=f"Unsupported monitoring provider: {code}")

    base_url = payload.base_url.strip() if payload.base_url else None
    external_org = (payload.external_org or "").strip() or None
    external_project_id = (payload.external_project_id or "").strip() or None
    service_name = (payload.service_name or "").strip() or None

    if base_url:
        try:
            validate_monitoring_url(base_url)
        except SSRFBlockedError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base_url (SSRF blocked): {exc}")

    now = utcnow_naive()
    raw_ingest_token: str | None = None
    ingest_hash: str | None = None
    ingest_prefix: str | None = None
    if code == "opentelemetry":
        raw_ingest_token, ingest_hash, ingest_prefix = generate_ingest_token()

    creds_dict: dict[str, str] = {
        k: v.strip()
        for k, v in (payload.credentials or {}).items()
        if isinstance(v, str) and v.strip()
    }
    enc_creds: str | None = encrypt_credentials(creds_dict) if creds_dict else None
    creds_ok = bool(creds_dict)

    initial_status: str
    last_sync_at = None
    last_error = None

    if code == "opentelemetry":
        initial_status = "connected"
    elif payload.verify_on_save:
        valid, val_err = validate_provider_payload(
            code,
            display_name=payload.display_name,
            base_url=base_url,
            external_org=external_org,
            external_project_id=external_project_id,
            credentials=creds_dict,
        )
        if not valid:
            if not payload.save_as_pending:
                raise HTTPException(status_code=400, detail=val_err or "Invalid provider configuration.")
            initial_status = "pending_verification"
            last_error = val_err
        else:
            transient = ProjectMonitoringConnection(
                project_id=project.id,
                provider_code=code,
                environment=payload.environment,
                display_name=payload.display_name.strip(),
                base_url=base_url,
                external_org=external_org,
                external_project_id=external_project_id,
                service_name=service_name,
                credentials_configured=creds_ok,
            )
            test_res = get_adapter(code).test_connection(transient, creds_dict)
            if test_res.ok and test_res.status == "connected":
                initial_status = "connected"
                last_sync_at = now
            elif test_res.ok and test_res.status == "pending_phase":
                initial_status = "pending_verification"
                last_error = test_res.message
            elif payload.save_as_pending:
                initial_status = "pending_verification"
                last_error = test_res.message
            else:
                raise HTTPException(status_code=400, detail=test_res.message)
    elif payload.save_as_pending:
        initial_status = "pending_verification"
    else:
        initial_status = (
            "not_configured"
            if not creds_ok
            else ("configured" if code in PHASE_READY_CODES else "pending_phase")
        )

    provider = (
        db.query(InfrastructureProviderCatalog)
        .filter(InfrastructureProviderCatalog.code == code)
        .first()
    )

    conn = ProjectMonitoringConnection(
        project_id=project.id,
        provider_id=provider.id if provider else None,
        provider_code=code,
        environment=payload.environment,
        display_name=payload.display_name.strip(),
        base_url=base_url,
        external_org=external_org,
        external_project_id=external_project_id,
        service_name=service_name,
        encrypted_credentials=enc_creds,
        credentials_configured=creds_ok,
        credentials_updated_at=now if creds_ok else None,
        ingest_token_hash=ingest_hash,
        ingest_token_prefix=ingest_prefix,
        status=initial_status,
        last_sync_at=last_sync_at,
        last_error=last_error,
        poll_interval_minutes=payload.poll_interval_minutes,
        capabilities_json=cap,
        enabled=payload.enabled,
    )
    db.add(conn)
    db.flush()
    log_activity(
        db,
        project_id=project.id,
        event_type="monitoring",
        title=f"Added monitoring connection: {conn.display_name}",
        description=f"Provider: {cap['name']} ({conn.environment}, status: {initial_status})",
        entity_type="monitoring_connection",
        entity_id=conn.id,
    )
    db.commit()
    db.refresh(conn)

    result = _serialize_connection(conn)
    if raw_ingest_token:
        result["newly_generated_ingest_token"] = raw_ingest_token
    return result


@router.patch("/projects/{project_id}/monitoring/connections/{conn_id}")
def update_monitoring_connection(
    project_id: int,
    conn_id: int,
    payload: MonitoringConnectionUpdate,
    db: Session = Depends(get_db),
):
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    data = payload.model_dump(exclude_unset=True)
    verify_on_save = bool(data.pop("verify_on_save", False))

    if "base_url" in data and data["base_url"]:
        try:
            validate_monitoring_url(data["base_url"])
        except SSRFBlockedError as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base_url (SSRF blocked): {exc}")

    creds_raw = data.pop("credentials", None)
    clean_creds: dict[str, str] = {}
    if isinstance(creds_raw, dict):
        clean_creds = {k: v.strip() for k, v in creds_raw.items() if isinstance(v, str) and v.strip()}

    for k, v in data.items():
        if isinstance(v, str):
            stripped = v.strip()
            setattr(conn, k, stripped if (stripped or k == "display_name") else None)
        else:
            setattr(conn, k, v)

    if clean_creds:
        conn.encrypted_credentials = encrypt_credentials(clean_creds)
        conn.credentials_configured = True
        conn.credentials_updated_at = utcnow_naive()

    if verify_on_save and conn.provider_code != "opentelemetry":
        effective_creds: dict[str, Any] = {}
        if clean_creds:
            effective_creds = clean_creds
        elif conn.encrypted_credentials:
            try:
                effective_creds = decrypt_credentials(conn.encrypted_credentials)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))
        test_res = get_adapter(conn.provider_code).test_connection(conn, effective_creds)
        if test_res.ok and test_res.status == "connected":
            conn.status = "connected"
            conn.last_sync_at = utcnow_naive()
            conn.last_error = None
        elif test_res.ok and test_res.status == "pending_phase":
            conn.status = "pending_verification"
            conn.last_error = test_res.message
        else:
            db.rollback()
            raise HTTPException(status_code=400, detail=test_res.message)

    db.commit()
    db.refresh(conn)
    return _serialize_connection(conn)


@router.delete(
    "/projects/{project_id}/monitoring/connections/{conn_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_monitoring_connection(
    project_id: int,
    conn_id: int,
    db: Session = Depends(get_db),
):
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    db.delete(conn)
    db.commit()
    return None


@router.post("/projects/{project_id}/monitoring/connections/{conn_id}/rotate-ingest-token")
def rotate_otlp_ingest_token(
    project_id: int,
    conn_id: int,
    db: Session = Depends(get_db),
):
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    if conn.provider_code != "opentelemetry":
        raise HTTPException(status_code=400, detail="Ingest tokens are only supported for OpenTelemetry connections.")
    raw, hashed, prefix = generate_ingest_token()
    conn.ingest_token_hash = hashed
    conn.ingest_token_prefix = prefix
    conn.ingest_token_revoked_at = None
    conn.status = "connected"
    db.commit()
    db.refresh(conn)
    res = _serialize_connection(conn)
    res["newly_generated_ingest_token"] = raw
    return res


@router.post("/projects/{project_id}/monitoring/connections/{conn_id}/revoke-ingest-token")
def revoke_otlp_ingest_token(
    project_id: int,
    conn_id: int,
    db: Session = Depends(get_db),
):
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    conn.ingest_token_revoked_at = utcnow_naive()
    conn.status = "not_configured"
    db.commit()
    db.refresh(conn)
    return _serialize_connection(conn)


@router.post("/projects/{project_id}/monitoring/connections/{conn_id}/test")
def test_monitoring_connection(
    project_id: int,
    conn_id: int,
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"mon_test:{project_id}:{conn_id}", max_requests=20)
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    creds: dict[str, Any] = {}
    if conn.encrypted_credentials:
        try:
            creds = decrypt_credentials(conn.encrypted_credentials)
        except ValueError as exc:
            conn.status = "error"
            conn.last_error = str(exc)
            db.commit()
            return {"ok": False, "status": "error", "message": str(exc)}

    adapter = get_adapter(conn.provider_code)
    result = adapter.test_connection(conn, creds)
    conn.status = result.status
    if result.ok:
        conn.last_sync_at = utcnow_naive()
    conn.last_error = None if result.ok else result.message
    db.commit()
    err_code = result.error_code
    if err_code == "success" and (not result.ok or result.status != "connected"):
        err_code = _infer_error_code(result.ok, result.status, result.message)
    return {
        "ok": result.ok,
        "status": result.status,
        "error_code": err_code,
        "message": result.message,
        "checked_at": to_iso_utc(utcnow_naive()),
    }


@router.post("/projects/{project_id}/monitoring/connections/{conn_id}/sync")
def sync_monitoring_connection(
    project_id: int,
    conn_id: int,
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"mon_sync:{project_id}:{conn_id}", max_requests=12)
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    creds: dict[str, Any] = {}
    if conn.encrypted_credentials:
        try:
            creds = decrypt_credentials(conn.encrypted_credentials)
        except ValueError as exc:
            conn.status = "error"
            conn.last_error = str(exc)
            db.commit()
            return {
                "ok": False,
                "status": "error",
                "message": str(exc),
                "deployments_saved": 0,
                "metrics_saved": 0,
                "unavailable_reasons": [],
                "synced_at": to_iso_utc(utcnow_naive()),
            }

    adapter = get_adapter(conn.provider_code)
    result = adapter.sync_to_db(db, conn, creds)
    now = utcnow_naive()
    conn.status = result.status
    conn.last_sync_at = now
    conn.last_error = None if result.status in ("connected", "pending_phase") else result.message

    if (
        result.deployments_saved > 0
        or result.metrics_saved > 0
        or result.incidents_saved > 0
        or result.logs_saved > 0
        or result.traces_saved > 0
    ):
        log_activity(
            db,
            project_id=conn.project_id,
            event_type="monitoring",
            title=f"Synced {conn.display_name}",
            description=result.message,
            entity_type="monitoring_connection",
            entity_id=conn.id,
        )
    db.commit()
    return {
        "ok": result.status == "connected",
        "status": result.status,
        "message": result.message,
        "deployments_saved": result.deployments_saved,
        "metrics_saved": result.metrics_saved,
        "incidents_saved": result.incidents_saved,
        "logs_saved": result.logs_saved,
        "traces_saved": result.traces_saved,
        "unavailable_reasons": result.unavailable_reasons,
        "synced_at": to_iso_utc(now),
    }


@router.get("/projects/{project_id}/monitoring/deployments")
def list_monitoring_deployments(
    project_id: int,
    time_range: str = Query("30d", alias="range"),
    env: str = Query("all"),
    provider: str = Query("all"),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    hours = _RANGE_HOURS.get(time_range, 720)
    since = utcnow_naive() - timedelta(hours=hours)

    q = db.query(MonitoringDeployment).filter(
        MonitoringDeployment.project_id == project.id,
        MonitoringDeployment.deployed_at >= since,
    )
    if env != "all":
        q = q.filter(MonitoringDeployment.environment == env)
    if provider != "all":
        q = q.filter(MonitoringDeployment.provider_code == provider)

    total = q.count()
    rows = q.order_by(desc(MonitoringDeployment.deployed_at), desc(MonitoringDeployment.id)).limit(limit).all()

    deploy_conns = (
        db.query(ProjectMonitoringConnection)
        .filter(
            ProjectMonitoringConnection.project_id == project.id,
            ProjectMonitoringConnection.provider_code.in_(DEPLOY_PROVIDER_CODES),
        )
        .all()
    )

    return {
        "items": [
            {
                "id": d.id,
                "connection_id": d.connection_id,
                "provider_code": d.provider_code,
                "provider_name": CAPABILITY_BY_CODE.get(d.provider_code, {}).get("name", d.provider_code),
                "environment": d.environment,
                "service_name": d.service_name,
                "external_deploy_id": d.external_deploy_id,
                "commit_sha": d.commit_sha,
                "commit_message": d.commit_message,
                "branch": d.branch,
                "release_tag": d.release_tag,
                "status": d.status,
                "url": d.url,
                "raw_source_url": d.raw_source_url,
                "duration_seconds": d.duration_seconds,
                "deployed_at": to_iso_utc(d.deployed_at),
            }
            for d in rows
        ],
        "total": total,
        "time_range": time_range,
        "environment": env,
        "provider": provider,
        "connected_deploy_sources": [_serialize_connection(c) for c in deploy_conns],
    }


@router.get("/projects/{project_id}/monitoring/incidents")
def list_monitoring_incidents(
    project_id: int,
    time_range: str = Query("30d", alias="range"),
    env: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    severity: str = Query("all"),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    hours = _RANGE_HOURS.get(time_range, 720)
    since = utcnow_naive() - timedelta(hours=hours)

    q = db.query(MonitoringIncident).filter(
        MonitoringIncident.project_id == project.id,
        MonitoringIncident.last_seen_at >= since,
    )
    if env != "all":
        q = q.filter(MonitoringIncident.environment == env)
    if status_filter != "all":
        q = q.filter(MonitoringIncident.status == status_filter)
    if severity != "all":
        q = q.filter(MonitoringIncident.severity == severity)

    total = q.count()
    open_count = (
        db.query(MonitoringIncident)
        .filter(
            MonitoringIncident.project_id == project.id,
            MonitoringIncident.status == "open",
        )
        .count()
    )
    rows = q.order_by(desc(MonitoringIncident.last_seen_at), desc(MonitoringIncident.id)).limit(limit).all()

    inc_conns = (
        db.query(ProjectMonitoringConnection)
        .filter(
            ProjectMonitoringConnection.project_id == project.id,
            ProjectMonitoringConnection.provider_code.in_(INCIDENT_PROVIDER_CODES),
        )
        .all()
    )
    return {
        "items": [
            {
                "id": inc.id,
                "connection_id": inc.connection_id,
                "provider_code": inc.provider_code,
                "provider_name": CAPABILITY_BY_CODE.get(inc.provider_code, {}).get("name", inc.provider_code),
                "environment": inc.environment,
                "service_name": inc.service_name,
                "external_id": inc.external_id,
                "incident_type": inc.incident_type,
                "severity": inc.severity,
                "status": inc.status,
                "title": inc.title,
                "message": inc.message,
                "affected_users": inc.affected_users,
                "event_count": inc.event_count,
                "release_tag": inc.release_tag,
                "first_seen_at": to_iso_utc(inc.first_seen_at),
                "last_seen_at": to_iso_utc(inc.last_seen_at),
                "resolved_at": to_iso_utc(inc.resolved_at),
                "linked_task_id": inc.linked_task_id,
                "source_url": inc.source_url,
            }
            for inc in rows
        ],
        "total": total,
        "open_count": open_count,
        "time_range": time_range,
        "environment": env,
        "status_filter": status_filter,
        "severity_filter": severity,
        "connected_incident_sources": [_serialize_connection(c) for c in inc_conns],
    }


@router.post("/projects/{project_id}/monitoring/incidents/{incident_id}/create-task")
def create_task_from_incident(
    project_id: int,
    incident_id: int,
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    inc = (
        db.query(MonitoringIncident)
        .filter(
            MonitoringIncident.id == incident_id,
            MonitoringIncident.project_id == project.id,
        )
        .first()
    )
    if inc is None:
        raise HTTPException(status_code=404, detail="Monitoring incident not found")

    # Duplicate-safe: return existing linked task if still present
    if inc.linked_task_id:
        existing_task = db.query(Task).filter(Task.id == inc.linked_task_id).first()
        if existing_task is not None:
            return {
                "already_exists": True,
                "incident_id": inc.id,
                "task_id": existing_task.id,
                "title": existing_task.title,
            }

    priority_map = {
        "critical": TaskPriority.CRITICAL.value,
        "warning": TaskPriority.HIGH.value,
        "info": TaskPriority.MEDIUM.value,
    }
    task_title = f"[{inc.provider_code.upper()}] {inc.title}"[:120]
    desc_lines = [
        f"Created from monitoring incident #{inc.id} ({inc.provider_code}, env: {inc.environment}).",
        f"Severity: {inc.severity} | Status: {inc.status}",
    ]
    if inc.affected_users is not None:
        desc_lines.append(f"Affected users: {inc.affected_users}")
    if inc.event_count is not None:
        desc_lines.append(f"Events: {inc.event_count}")
    if inc.release_tag:
        desc_lines.append(f"Release: {inc.release_tag}")
    if inc.message:
        desc_lines.append(f"Details: {inc.message}")
    if inc.source_url:
        desc_lines.append(f"Source: {inc.source_url}")

    task = Task(
        project_id=project.id,
        title=task_title,
        description="\n".join(desc_lines),
        status=TaskStatus.TODO.value,
        priority=priority_map.get(inc.severity, TaskPriority.MEDIUM.value),
        is_client_visible=False,
    )
    db.add(task)
    db.flush()
    inc.linked_task_id = task.id
    log_activity(
        db,
        project_id=project.id,
        event_type="monitoring",
        title=f"Created task from incident: {inc.title[:80]}",
        description=f"Task #{task.id} linked to {inc.provider_code} incident #{inc.id}",
        entity_type="task",
        entity_id=task.id,
    )
    db.commit()
    return {
        "already_exists": False,
        "incident_id": inc.id,
        "task_id": task.id,
        "title": task.title,
    }


@router.get("/projects/{project_id}/monitoring/logs")
def list_monitoring_logs(
    project_id: int,
    time_range: str = Query("24h", alias="range"),
    env: str = Query("all"),
    level: str = Query("all"),
    trace_id: str = Query(""),
    search: str = Query(""),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    hours = _RANGE_HOURS.get(time_range, 24)
    since = utcnow_naive() - timedelta(hours=hours)

    q = db.query(MonitoringLogEntry).filter(
        MonitoringLogEntry.project_id == project.id,
        MonitoringLogEntry.logged_at >= since,
    )
    if env != "all":
        q = q.filter(MonitoringLogEntry.environment == env)
    if level != "all":
        q = q.filter(MonitoringLogEntry.level == level.lower())
    if trace_id.strip():
        q = q.filter(MonitoringLogEntry.trace_id == trace_id.strip())
    if search.strip():
        pat = f"%{search.strip()}%"
        q = q.filter(or_(MonitoringLogEntry.message.ilike(pat), MonitoringLogEntry.service_name.ilike(pat)))

    total = q.count()
    rows = q.order_by(desc(MonitoringLogEntry.logged_at), desc(MonitoringLogEntry.id)).limit(limit).all()
    return {
        "items": [
            {
                "id": row.id,
                "provider_code": row.provider_code,
                "environment": row.environment,
                "service_name": row.service_name,
                "level": row.level,
                "message": row.message,
                "trace_id": row.trace_id,
                "attributes": row.attributes_json or {},
                "logged_at": to_iso_utc(row.logged_at),
            }
            for row in rows
        ],
        "total": total,
        "time_range": time_range,
        "environment": env,
    }


@router.get("/projects/{project_id}/monitoring/traces")
def list_monitoring_traces(
    project_id: int,
    time_range: str = Query("24h", alias="range"),
    env: str = Query("all"),
    errors_only: bool = Query(False),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    hours = _RANGE_HOURS.get(time_range, 24)
    since = utcnow_naive() - timedelta(hours=hours)

    q = db.query(MonitoringTrace).filter(
        MonitoringTrace.project_id == project.id,
        MonitoringTrace.started_at >= since,
    )
    if env != "all":
        q = q.filter(MonitoringTrace.environment == env)
    if errors_only:
        q = q.filter(MonitoringTrace.is_error.is_(True))

    total = q.count()
    rows = q.order_by(desc(MonitoringTrace.started_at), desc(MonitoringTrace.id)).limit(limit).all()
    return {
        "items": [
            {
                "id": tr.id,
                "provider_code": tr.provider_code,
                "environment": tr.environment,
                "service_name": tr.service_name,
                "trace_id": tr.trace_id,
                "root_span_name": tr.root_span_name,
                "http_method": tr.http_method,
                "http_route": tr.http_route,
                "http_status": tr.http_status,
                "duration_ms": float(tr.duration_ms) if tr.duration_ms is not None else None,
                "db_duration_ms": float(tr.db_duration_ms) if tr.db_duration_ms is not None else None,
                "span_count": tr.span_count,
                "is_error": bool(tr.is_error),
                "is_sampled": bool(tr.is_sampled),
                "sample_rate": float(tr.sample_rate) if tr.sample_rate is not None else None,
                "spans": tr.spans_json or [],
                "started_at": to_iso_utc(tr.started_at),
            }
            for tr in rows
        ],
        "total": total,
        "time_range": time_range,
        "environment": env,
    }


def _resolve_otel_connection(db: Session, raw_token: str) -> ProjectMonitoringConnection:
    cleaned = (raw_token or "").strip()
    if len(cleaned) < 16 or not cleaned.startswith("bf_otel_"):
        raise HTTPException(status_code=401, detail="Invalid OTLP ingest token.")
    digest = hash_ingest_token(cleaned)
    conn = (
        db.query(ProjectMonitoringConnection)
        .filter(
            ProjectMonitoringConnection.provider_code == "opentelemetry",
            ProjectMonitoringConnection.ingest_token_hash == digest,
        )
        .first()
    )
    if conn is None:
        raise HTTPException(status_code=401, detail="Unknown OTLP ingest token.")
    if conn.ingest_token_revoked_at is not None or not conn.enabled:
        raise HTTPException(status_code=403, detail="OTLP ingest token has been revoked or disabled.")
    return conn


async def _read_otlp_json(request: Request) -> dict[str, Any]:
    ct = (request.headers.get("content-type") or "").lower()
    if "protobuf" in ct:
        raise HTTPException(
            status_code=415,
            detail=(
                "OTLP/HTTP Protobuf packages (opentelemetry-proto / protobuf) are not installed "
                "in this runtime. Configure your OTel exporter to send OTLP/HTTP JSON "
                "(Content-Type: application/json) instead."
            ),
        )
    raw = await request.body()
    if len(raw) > MAX_OTLP_PAYLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"OTLP payload exceeds maximum size ({MAX_OTLP_PAYLOAD_BYTES} bytes).",
        )
    try:
        parsed = json.loads(raw.decode("utf-8")) if raw else {}
    except (UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid OTLP JSON payload: {exc}")
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=400, detail="OTLP payload root must be a JSON object.")
    return parsed


@ingest_router.post("/monitoring/ingest/otel/{token}/v1/{signal}")
async def otlp_http_json_ingest(
    token: str,
    signal: str,
    request: Request,
    db: Session = Depends(get_db),
):
    sig = signal.strip().lower()
    if sig not in ("traces", "metrics", "logs"):
        raise HTTPException(status_code=404, detail="Unsupported OTLP signal. Use traces, metrics, or logs.")

    conn = _resolve_otel_connection(db, token)
    shared_monitoring_limiter.check(db, f"otel_ingest:{conn.id}", max_requests=60)
    payload = await _read_otlp_json(request)

    if sig == "traces":
        stats = ingest_otlp_traces(db, conn, payload)
    elif sig == "metrics":
        stats = ingest_otlp_metrics(db, conn, payload)
    else:
        stats = ingest_otlp_logs(db, conn, payload)

    conn.status = "connected"
    conn.last_sync_at = utcnow_naive()
    conn.last_error = None
    db.commit()
    return {"ok": True, "signal": sig, "project_id": conn.project_id, **stats}


# --- Phase 5 Server-Side Proxies (Grafana & Prometheus; zero tokens exposed to browsers) ---


@router.get("/projects/{project_id}/monitoring/grafana/dashboards")
def proxy_grafana_dashboards(
    project_id: int,
    conn_id: int = Query(...),
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"grafana_proxy:{project_id}:{conn_id}", max_requests=30)
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    if conn.provider_code != "grafana_cloud":
        raise HTTPException(status_code=400, detail="Connection is not a Grafana provider.")
    creds = decrypt_credentials(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    adapter = get_adapter("grafana_cloud")
    if not isinstance(adapter, GrafanaAdapter):
        raise HTTPException(status_code=500, detail="Grafana adapter not registered.")
    try:
        dashboards = adapter.list_dashboards_proxy(conn, creds)
    except (SSRFBlockedError, UpstreamAPIError) as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    return {"items": dashboards, "total": len(dashboards), "proxy_mode": "server_side_proxy_only"}


@router.get("/projects/{project_id}/monitoring/grafana/dashboards/{uid}")
def proxy_grafana_dashboard_detail(
    project_id: int,
    uid: str,
    conn_id: int = Query(...),
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"grafana_proxy:{project_id}:{conn_id}", max_requests=30)
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    if conn.provider_code != "grafana_cloud":
        raise HTTPException(status_code=400, detail="Connection is not a Grafana provider.")
    creds = decrypt_credentials(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    adapter = get_adapter("grafana_cloud")
    if not isinstance(adapter, GrafanaAdapter):
        raise HTTPException(status_code=500, detail="Grafana adapter not registered.")
    try:
        return adapter.get_dashboard_proxy(conn, creds, uid)
    except (SSRFBlockedError, UpstreamAPIError) as exc:
        code = 400 if getattr(exc, "status_code", None) == 400 else 502
        raise HTTPException(status_code=code, detail=str(exc))


@router.get("/projects/{project_id}/monitoring/prometheus/query")
def proxy_prometheus_query(
    project_id: int,
    conn_id: int = Query(...),
    query: str = Query(..., min_length=1, max_length=300),
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"prom_proxy:{project_id}:{conn_id}", max_requests=30)
    conn = _get_project_connection_or_404(db, project_id, conn_id)
    if conn.provider_code != "prometheus":
        raise HTTPException(status_code=400, detail="Connection is not a Prometheus provider.")
    creds = decrypt_credentials(conn.encrypted_credentials) if conn.encrypted_credentials else {}
    adapter = get_adapter("prometheus")
    if not isinstance(adapter, PrometheusAdapter):
        raise HTTPException(status_code=500, detail="Prometheus adapter not registered.")
    try:
        return adapter.instant_query(conn, creds, query)
    except (SSRFBlockedError, UpstreamAPIError) as exc:
        code = 400 if getattr(exc, "status_code", None) == 400 else 502
        raise HTTPException(status_code=code, detail=str(exc))


@router.get("/projects/{project_id}/monitoring/analytics")
def get_monitoring_analytics(
    project_id: int,
    env: str = Query("all"),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    q = db.query(MonitoringProductAnalytics).filter(
        MonitoringProductAnalytics.project_id == project.id
    )
    if env != "all":
        q = q.filter(MonitoringProductAnalytics.environment == env)
    rows = q.order_by(desc(MonitoringProductAnalytics.fetched_at), desc(MonitoringProductAnalytics.id)).limit(12).all()

    sources = (
        db.query(ProjectMonitoringConnection)
        .filter(
            ProjectMonitoringConnection.project_id == project.id,
            ProjectMonitoringConnection.provider_code.in_(ANALYTICS_PROVIDER_CODES),
        )
        .all()
    )

    def _ser(r: MonitoringProductAnalytics) -> dict[str, Any]:
        return {
            "id": r.id,
            "environment": r.environment,
            "window_label": r.window_label,
            "visitors": r.visitors,
            "active_users": r.active_users,
            "sessions": r.sessions,
            "total_events": r.total_events,
            "top_events": r.top_events_json or [],
            "retention": r.retention_json or {},
            "fetched_at": to_iso_utc(r.fetched_at),
        }

    return {
        "latest": _ser(rows[0]) if rows else None,
        "history": [_ser(r) for r in rows],
        "connected_analytics_sources": [_serialize_connection(c) for c in sources],
    }


@router.post("/projects/{project_id}/monitoring/correlations/run")
def run_project_correlations(
    project_id: int,
    time_range: str = Query("7d", alias="range"),
    env: str = Query("all"),
    db: Session = Depends(get_db),
):
    shared_monitoring_limiter.check(db, f"mon_corr:{project_id}", max_requests=20)
    project = get_project_or_404(db, project_id)
    hours = _RANGE_HOURS.get(time_range, 168)
    rows = compute_project_correlations(db, project.id, env=env, range_hours=hours)
    db.commit()
    return {
        "count": len(rows),
        "clock_skew_tolerance_seconds": CLOCK_SKEW_TOLERANCE_SECONDS,
        "items": [
            {
                "id": co.id,
                "environment": co.environment,
                "correlation_type": co.correlation_type,
                "confidence": co.confidence,
                "title": co.title,
                "evidence_summary": co.evidence_summary,
                "evidence": co.evidence_json or {},
                "clock_skew_tolerance_seconds": co.clock_skew_tolerance_seconds,
                "sampling_note": co.sampling_note,
                "window_start": to_iso_utc(co.window_start),
                "window_end": to_iso_utc(co.window_end),
            }
            for co in rows
        ],
    }


@router.get("/projects/{project_id}/monitoring/correlations")
def list_project_correlations(
    project_id: int,
    time_range: str = Query("7d", alias="range"),
    env: str = Query("all"),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    hours = _RANGE_HOURS.get(time_range, 168)
    since = utcnow_naive() - timedelta(hours=hours)
    q = db.query(MonitoringCorrelation).filter(
        MonitoringCorrelation.project_id == project.id,
        MonitoringCorrelation.window_end >= since,
    )
    if env != "all":
        q = q.filter(MonitoringCorrelation.environment == env)
    rows = q.order_by(desc(MonitoringCorrelation.window_end), desc(MonitoringCorrelation.id)).limit(50).all()
    return {
        "items": [
            {
                "id": co.id,
                "environment": co.environment,
                "correlation_type": co.correlation_type,
                "confidence": co.confidence,
                "title": co.title,
                "evidence_summary": co.evidence_summary,
                "evidence": co.evidence_json or {},
                "clock_skew_tolerance_seconds": co.clock_skew_tolerance_seconds,
                "sampling_note": co.sampling_note,
                "window_start": to_iso_utc(co.window_start),
                "window_end": to_iso_utc(co.window_end),
            }
            for co in rows
        ],
        "total": len(rows),
        "clock_skew_tolerance_seconds": CLOCK_SKEW_TOLERANCE_SECONDS,
    }


@router.get("/projects/{project_id}/monitoring/overview")
def get_monitoring_overview(
    project_id: int,
    time_range: str = Query("24h", alias="range"),
    env: str = Query("all"),
    db: Session = Depends(get_db),
):
    project = get_project_or_404(db, project_id)
    hours = _RANGE_HOURS.get(time_range, 24)
    since = utcnow_naive() - timedelta(hours=hours)

    conn_q = db.query(ProjectMonitoringConnection).filter(
        ProjectMonitoringConnection.project_id == project.id
    )
    if env != "all":
        conn_q = conn_q.filter(ProjectMonitoringConnection.environment == env)
    connections = conn_q.all()

    if not connections:
        return {
            "project_id": project.id,
            "project_name": project.name,
            "time_range": time_range,
            "environment": env,
            "health_status": "no_sources",
            "connected_count": 0,
            "connections": [],
            "metrics": {},
            "latest_deployment": None,
            "open_incidents_count": 0,
            "recent_correlations": [],
            "clock_skew_tolerance_seconds": CLOCK_SKEW_TOLERANCE_SECONDS,
            "retention_policy": {
                "max_logs": MAX_LOG_ENTRIES_PER_PROJECT,
                "max_traces": MAX_TRACES_PER_PROJECT,
                "max_metric_points_per_series": MAX_METRIC_POINTS_PER_SERIES,
                "retention_days": RETENTION_DAYS_DEFAULT,
            },
            "note": "No monitoring sources connected yet. Real metrics appear only after connecting verified providers.",
        }

    # Strictly pull real stored rows within window (never fabricate dummy metrics)
    def _latest_metric(name: str) -> dict[str, Any] | None:
        mq = db.query(MonitoringMetricPoint).filter(
            MonitoringMetricPoint.project_id == project.id,
            MonitoringMetricPoint.metric_name == name,
            MonitoringMetricPoint.recorded_at >= since,
        )
        if env != "all":
            mq = mq.filter(MonitoringMetricPoint.environment == env)
        pt = mq.order_by(desc(MonitoringMetricPoint.recorded_at)).first()
        if pt is None:
            return None
        return {
            "value": float(pt.value),
            "unit": pt.unit,
            "provider_code": pt.provider_code,
            "is_sampled": bool(pt.is_sampled),
            "sample_rate": float(pt.sample_rate) if pt.sample_rate is not None else None,
            "recorded_at": to_iso_utc(pt.recorded_at),
            "source_ref": pt.source_ref,
        }

    dep_q = db.query(MonitoringDeployment).filter(
        MonitoringDeployment.project_id == project.id,
        MonitoringDeployment.deployed_at >= since,
    )
    inc_q = db.query(MonitoringIncident).filter(
        MonitoringIncident.project_id == project.id,
        MonitoringIncident.status == "open",
    )
    corr_q = db.query(MonitoringCorrelation).filter(
        MonitoringCorrelation.project_id == project.id,
        MonitoringCorrelation.window_end >= since,
    )
    log_q = db.query(MonitoringLogEntry).filter(
        MonitoringLogEntry.project_id == project.id,
        MonitoringLogEntry.logged_at >= since,
    )
    trace_q = db.query(MonitoringTrace).filter(
        MonitoringTrace.project_id == project.id,
        MonitoringTrace.started_at >= since,
    )
    pa_q = db.query(MonitoringProductAnalytics).filter(
        MonitoringProductAnalytics.project_id == project.id
    )
    if env != "all":
        dep_q = dep_q.filter(MonitoringDeployment.environment == env)
        inc_q = inc_q.filter(MonitoringIncident.environment == env)
        corr_q = corr_q.filter(MonitoringCorrelation.environment == env)
        log_q = log_q.filter(MonitoringLogEntry.environment == env)
        trace_q = trace_q.filter(MonitoringTrace.environment == env)
        pa_q = pa_q.filter(MonitoringProductAnalytics.environment == env)

    latest_dep = dep_q.order_by(desc(MonitoringDeployment.deployed_at)).first()
    open_inc_count = inc_q.count()
    crit_open = inc_q.filter(MonitoringIncident.severity == "critical").count()
    recent_corr = corr_q.order_by(desc(MonitoringCorrelation.window_end)).limit(5).all()
    latest_pa = pa_q.order_by(desc(MonitoringProductAnalytics.fetched_at)).first()

    metrics_map = {
        k: _latest_metric(k)
        for k in (
            "uptime_pct",
            "active_users",
            "http_requests",
            "api_latency_p95_ms",
            "error_rate_pct",
            "cpu_pct",
            "ram_pct",
            "db_latency_ms",
        )
    }
    has_any_data = any(v is not None for v in metrics_map.values()) or latest_dep is not None or latest_pa is not None
    if crit_open > 0:
        health = "critical"
    elif open_inc_count > 0:
        health = "degraded"
    elif has_any_data:
        health = "healthy"
    else:
        health = "awaiting_data"

    return {
        "project_id": project.id,
        "project_name": project.name,
        "time_range": time_range,
        "environment": env,
        "health_status": health,
        "connected_count": len(connections),
        "connections": [_serialize_connection(c) for c in connections],
        "metrics": metrics_map,
        "latest_deployment": (
            {
                "id": latest_dep.id,
                "provider_code": latest_dep.provider_code,
                "status": latest_dep.status,
                "commit_sha": latest_dep.commit_sha,
                "branch": latest_dep.branch,
                "release_tag": latest_dep.release_tag,
                "deployed_at": to_iso_utc(latest_dep.deployed_at),
                "url": latest_dep.url,
            }
            if latest_dep
            else None
        ),
        "open_incidents_count": open_inc_count,
        "deployments_count": dep_q.count(),
        "logs_count": log_q.count(),
        "traces_count": trace_q.count(),
        "product_analytics": (
            {
                "visitors": latest_pa.visitors,
                "active_users": latest_pa.active_users,
                "sessions": latest_pa.sessions,
                "total_events": latest_pa.total_events,
                "fetched_at": to_iso_utc(latest_pa.fetched_at),
            }
            if latest_pa
            else None
        ),
        "recent_correlations": [
            {
                "id": co.id,
                "title": co.title,
                "confidence": co.confidence,
                "evidence_summary": co.evidence_summary,
                "clock_skew_tolerance_seconds": co.clock_skew_tolerance_seconds,
                "sampling_note": co.sampling_note,
                "window_start": to_iso_utc(co.window_start),
                "window_end": to_iso_utc(co.window_end),
            }
            for co in recent_corr
        ],
        "clock_skew_tolerance_seconds": CLOCK_SKEW_TOLERANCE_SECONDS,
        "retention_policy": {
            "max_logs": MAX_LOG_ENTRIES_PER_PROJECT,
            "max_traces": MAX_TRACES_PER_PROJECT,
            "max_metric_points_per_series": MAX_METRIC_POINTS_PER_SERIES,
            "retention_days": RETENTION_DAYS_DEFAULT,
        },
    }

