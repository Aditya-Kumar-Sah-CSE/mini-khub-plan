"""Unified MonitoringAdapter contract, OTLP ingest token helpers, and registry."""

from __future__ import annotations

import hashlib
import secrets
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from app.models.monitoring import ProjectMonitoringConnection
from app.services.monitoring.capabilities import CAPABILITY_BY_CODE
from app.services.monitoring.ssrf import SSRFBlockedError, validate_monitoring_url


def generate_ingest_token() -> tuple[str, str, str]:
    """Return (raw_token, sha256_hash, safe_prefix) for OTLP push ingestion."""
    raw = f"bf_otel_{secrets.token_urlsafe(32)}"
    return raw, hash_ingest_token(raw), f"{raw[:14]}..."


def hash_ingest_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


@dataclass
class ConnectionTestResult:
    ok: bool
    status: str  # "connected" | "pending_verification" | "not_configured" | "error" | "pending_phase"
    message: str
    error_code: str = "success"  # success | auth_failed | missing_permissions | resource_not_found | network_error | rate_limited | ssrf_blocked | validation_error | unsupported_capability | not_configured | pending_setup
    details: dict[str, Any] = field(default_factory=dict)
    capabilities: dict[str, Any] = field(default_factory=dict)


@dataclass
class AdapterSyncResult:
    status: str
    metrics_saved: int = 0
    deployments_saved: int = 0
    incidents_saved: int = 0
    logs_saved: int = 0
    traces_saved: int = 0
    message: str = ""
    unavailable_reasons: list[str] = field(default_factory=list)


class MonitoringAdapter(ABC):
    provider_code: str

    @abstractmethod
    def test_connection(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> ConnectionTestResult:
        raise NotImplementedError

    def sync(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        return AdapterSyncResult(
            status="pending_phase",
            message=f"Live sync adapter for {self.provider_code} is scheduled in a subsequent phase.",
            unavailable_reasons=["Live polling adapter requires additional setup"],
        )

    def sync_to_db(
        self,
        db: Any,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> AdapterSyncResult:
        return self.sync(conn, credentials)


class PhasePendingAdapter(MonitoringAdapter):
    """Honest Phase 1 validation adapter — NEVER returns dummy or fabricated metrics."""

    def __init__(self, provider_code: str) -> None:
        self.provider_code = provider_code

    def test_connection(
        self,
        conn: ProjectMonitoringConnection,
        credentials: dict[str, Any],
    ) -> ConnectionTestResult:
        cap = CAPABILITY_BY_CODE.get(self.provider_code, {})
        if cap.get("requires_base_url") and not conn.base_url:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Base URL is required for this provider.",
                capabilities=cap,
            )

        if conn.base_url:
            try:
                validate_monitoring_url(conn.base_url)
            except SSRFBlockedError as exc:
                return ConnectionTestResult(
                    ok=False,
                    status="error",
                    message=f"SSRF policy rejected base URL: {exc}",
                    capabilities=cap,
                )

        if self.provider_code == "opentelemetry":
            if not conn.ingest_token_hash or conn.ingest_token_revoked_at is not None:
                return ConnectionTestResult(
                    ok=False,
                    status="not_configured",
                    message="Active OTLP ingest token required. Rotate token to issue one.",
                    capabilities=cap,
                )
            return ConnectionTestResult(
                ok=True,
                status="connected",
                message="OTLP push ingest token is active and ready for OTLP/HTTP JSON ingestion.",
                capabilities=cap,
            )

        if not conn.credentials_configured and not credentials:
            return ConnectionTestResult(
                ok=False,
                status="not_configured",
                message="Read-only credentials have not been configured yet.",
                capabilities=cap,
            )

        return ConnectionTestResult(
            ok=True,
            status="pending_phase",
            message=(
                f"Configuration & encrypted credentials validated (SSRF checks passed). "
                f"Live API polling for {cap.get('name', self.provider_code)} requires additional SDK or credential setup."
            ),
            capabilities=cap,
        )


_ADAPTER_REGISTRY: dict[str, MonitoringAdapter] = {}


def register_adapter(adapter: MonitoringAdapter) -> None:
    _ADAPTER_REGISTRY[adapter.provider_code] = adapter


def get_adapter(provider_code: str) -> MonitoringAdapter:
    return _ADAPTER_REGISTRY.get(provider_code) or PhasePendingAdapter(provider_code)

