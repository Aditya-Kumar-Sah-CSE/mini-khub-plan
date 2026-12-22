"""Authoritative 15-provider capability matrix for Unified Monitoring & Observability."""

from __future__ import annotations

import importlib.util
from typing import Any

from app.services.monitoring.provider_schemas import (
    PROVIDER_GROUPS,
    PROVIDER_WIZARD_SCHEMAS,
)


def otlp_protobuf_supported() -> bool:
    try:
        return bool(importlib.util.find_spec("google.protobuf")) and bool(
            importlib.util.find_spec("opentelemetry.proto")
        )
    except (ImportError, ModuleNotFoundError, ValueError):
        return False


def get_otlp_protocol_matrix() -> dict[str, Any]:
    pb_ready = otlp_protobuf_supported()
    return {
        "otlp_http_json": {
            "supported": True,
            "content_type": "application/json",
            "endpoint_pattern": "/api/v1/monitoring/ingest/otel/{token}/v1/{traces,metrics,logs}",
            "notes": "Native OTLP/HTTP JSON receiver with PII scrubbing & shared rate limits.",
        },
        "otlp_http_protobuf": {
            "supported": pb_ready,
            "content_type": "application/x-protobuf",
            "notes": (
                "Protobuf decoding packages detected."
                if pb_ready
                else "Optional opentelemetry-proto/protobuf packages not installed; returns HTTP 415 with JSON guidance until installed."
            ),
        },
        "otlp_grpc": {
            "supported": False,
            "content_type": "application/grpc",
            "notes": "Not supported on standard HTTP PaaS (Render/Vercel). Export from your OTel Collector via OTLP/HTTP instead.",
        },
    }


PROVIDER_CAPABILITIES: list[dict[str, Any]] = [
    {
        "provider_code": "github",
        "name": "GitHub",
        "category": "deployments",
        "phase": 2,
        "requires_base_url": False,
        "auth_method": "Fine-grained PAT / GitHub App Bearer token",
        "required_permissions": ["actions:read", "deployments:read", "contents:read"],
        "rate_limit": "5,000 req/hr (authenticated)",
        "available_metrics": ["deployments", "commits", "releases", "ci_runs", "deploy_status"],
        "unavailable_metrics": ["cpu_ram", "app_errors", "product_analytics"],
        "docs_url": "https://docs.github.com/en/rest",
        "notes": "Strictly read-only repository deployment & release timeline.",
    },
    {
        "provider_code": "vercel",
        "name": "Vercel",
        "category": "deployments",
        "phase": 2,
        "requires_base_url": False,
        "auth_method": "Bearer Token (read-only team/project scope)",
        "required_permissions": ["deployments:read"],
        "rate_limit": "~100 req/min (endpoint-dependent)",
        "available_metrics": ["deployments", "build_duration", "commit_sha", "deploy_status", "build_events"],
        "unavailable_metrics": ["raw_cpu_ram", "web_analytics_without_pro_drain"],
        "docs_url": "https://vercel.com/docs/rest-api",
        "notes": "Runtime logs & Web Analytics depend on Vercel plan and Log Drains.",
    },
    {
        "provider_code": "render",
        "name": "Render",
        "category": "deployments",
        "phase": 2,
        "requires_base_url": False,
        "auth_method": "Bearer API Key",
        "required_permissions": ["read_services", "read_deploys"],
        "rate_limit": "~400 req/min",
        "available_metrics": ["deployments", "deploy_status", "commit_sha", "service_events"],
        "unavailable_metrics": ["granular_apm_spans", "plan_gated_metrics"],
        "docs_url": "https://api-docs.render.com/",
        "notes": "Metrics availability varies by Render service plan.",
    },
    {
        "provider_code": "railway",
        "name": "Railway",
        "category": "deployments",
        "phase": 2,
        "requires_base_url": False,
        "auth_method": "Project/Team Bearer Token (GraphQL v2)",
        "required_permissions": ["read_project", "read_deployments"],
        "rate_limit": "Workspace tier limits",
        "available_metrics": ["deployments", "deploy_status", "cpu_pct", "ram_pct", "network_bytes"],
        "unavailable_metrics": ["deep_apm_spans", "db_query_plans"],
        "docs_url": "https://docs.railway.com/guides/public-api",
        "notes": "Uses GraphQL v2 endpoint (backboard.railway.app/graphql/v2).",
    },
    {
        "provider_code": "sentry",
        "name": "Sentry",
        "category": "errors",
        "phase": 3,
        "requires_base_url": False,
        "auth_method": "Bearer Auth Token",
        "required_permissions": ["project:read", "event:read", "org:read"],
        "rate_limit": "Header-driven (~40 req/sec burst)",
        "available_metrics": ["errors", "affected_users", "releases", "api_latency_p95_ms"],
        "unavailable_metrics": ["raw_cpu_ram", "full_infra_logs"],
        "docs_url": "https://docs.sentry.io/api/",
        "notes": "Latency metrics require Sentry Performance tracing to be enabled.",
    },
    {
        "provider_code": "opentelemetry",
        "name": "OpenTelemetry (OTLP)",
        "category": "traces",
        "phase": 4,
        "requires_base_url": False,
        "auth_method": "Per-project SHA-256 hashed ingest token",
        "required_permissions": ["ingest_only"],
        "rate_limit": "Shared DB-backed rate limiter",
        "available_metrics": ["api_latency_p95_ms", "db_latency_ms", "distributed_traces", "error_spans"],
        "unavailable_metrics": ["historical_pull_without_tempo_prometheus"],
        "docs_url": "https://opentelemetry.io/docs/specs/otlp/",
        "notes": "OTLP/HTTP JSON supported natively; Protobuf conditional; gRPC unsupported on standard HTTP PaaS.",
    },
    {
        "provider_code": "grafana_cloud",
        "name": "Grafana",
        "category": "dashboards",
        "phase": 5,
        "requires_base_url": True,
        "auth_method": "Service Account Token (Viewer role, server-side proxy ONLY)",
        "required_permissions": ["dashboards:read", "datasources:query"],
        "rate_limit": "Self-hosted / Grafana Cloud tier",
        "available_metrics": ["dashboards", "panel_series_via_proxy", "alert_states"],
        "unavailable_metrics": ["direct_browser_token_embed", "unbacked_metrics"],
        "docs_url": "https://grafana.com/docs/grafana/latest/developers/http_api/",
        "notes": "Browser NEVER receives Grafana service tokens; all queries/dashboards proxy server-side via BuildFlow.",
    },
    {
        "provider_code": "prometheus",
        "name": "Prometheus",
        "category": "metrics",
        "phase": 5,
        "requires_base_url": True,
        "auth_method": "Bearer / Basic auth via HTTPS proxy",
        "required_permissions": ["read_query_api"],
        "rate_limit": "Self-hosted server limits",
        "available_metrics": ["cpu_pct", "ram_pct", "network_bytes", "http_requests", "api_latency_p95_ms"],
        "unavailable_metrics": ["product_analytics", "full_logs"],
        "docs_url": "https://prometheus.io/docs/prometheus/latest/querying/api/",
        "notes": "Aggregated points only — BuildFlow NEVER mirrors entire Prometheus TSDB.",
    },
    {
        "provider_code": "loki",
        "name": "Loki",
        "category": "logs",
        "phase": 5,
        "requires_base_url": True,
        "auth_method": "Bearer / Basic auth + optional X-Scope-OrgID",
        "required_permissions": ["logs:read"],
        "rate_limit": "Self-hosted / Cloud tier",
        "available_metrics": ["log_streams", "error_logs", "log_volume"],
        "unavailable_metrics": ["unbounded_log_mirroring"],
        "docs_url": "https://grafana.com/docs/loki/latest/reference/loki-http-api/",
        "notes": "Bounded excerpt cache (max 500 logs/project); full queries execute on demand.",
    },
    {
        "provider_code": "tempo",
        "name": "Tempo",
        "category": "traces",
        "phase": 5,
        "requires_base_url": True,
        "auth_method": "Bearer / Basic auth + optional X-Scope-OrgID",
        "required_permissions": ["traces:read"],
        "rate_limit": "Self-hosted / Cloud tier",
        "available_metrics": ["distributed_traces", "span_durations", "db_latency_ms"],
        "unavailable_metrics": ["unbounded_trace_mirroring"],
        "docs_url": "https://grafana.com/docs/tempo/latest/api_docs/",
        "notes": "Bounded summary cache (max 200 traces/project); sampling metadata preserved.",
    },
    {
        "provider_code": "posthog",
        "name": "PostHog",
        "category": "analytics",
        "phase": 6,
        "requires_base_url": False,
        "auth_method": "Personal API Key (read-only HogQL)",
        "required_permissions": ["query:read", "insight:read"],
        "rate_limit": "~240 req/min (HogQL limits)",
        "available_metrics": ["visitors", "active_users", "sessions", "events", "retention"],
        "unavailable_metrics": ["cpu_ram", "db_connections"],
        "docs_url": "https://posthog.com/docs/api/query",
        "notes": "Uses read-only HogQL queries; optional base_url for EU/self-hosted PostHog.",
    },
    {
        "provider_code": "uptime_kuma",
        "name": "Uptime Kuma",
        "category": "uptime",
        "phase": 7,
        "requires_base_url": True,
        "auth_method": "Public status slug or /metrics Basic/API key",
        "required_permissions": ["status_page_read"],
        "rate_limit": "Self-hosted limits",
        "available_metrics": ["uptime_pct", "response_time_ms", "monitor_status"],
        "unavailable_metrics": ["official_rest_incident_history"],
        "docs_url": "https://github.com/louislam/uptime-kuma",
        "notes": "No official stable REST API for historical incidents; reads status JSON and Prometheus /metrics.",
    },
    {
        "provider_code": "aws_ec2",
        "name": "AWS (CloudWatch)",
        "category": "cloud",
        "phase": 7,
        "requires_base_url": False,
        "auth_method": "IAM Read-Only Access Key / Role (SigV4)",
        "required_permissions": ["cloudwatch:GetMetricData", "logs:StartQuery"],
        "rate_limit": "Regional CloudWatch TPS (billed per 1k queries)",
        "available_metrics": ["cpu_pct", "network_bytes", "db_connections", "alb_latency"],
        "unavailable_metrics": ["ram_without_cloudwatch_agent"],
        "docs_url": "https://docs.aws.amazon.com/AmazonCloudWatch/latest/APIReference/",
        "notes": "Requires boto3 for SigV4; poll interval >= 15–60 min to control CloudWatch query charges.",
    },
    {
        "provider_code": "gcp_cloud_run",
        "name": "Google Cloud (Monitoring)",
        "category": "cloud",
        "phase": 7,
        "requires_base_url": False,
        "auth_method": "Service Account JSON (read-only)",
        "required_permissions": ["roles/monitoring.viewer", "roles/logging.viewer"],
        "rate_limit": "Project Monitoring API quota",
        "available_metrics": ["http_requests", "api_latency_p95_ms", "cpu_pct", "ram_pct", "error_logs"],
        "unavailable_metrics": ["product_analytics"],
        "docs_url": "https://cloud.google.com/monitoring/api/ref_v3/rest",
        "notes": "Requires google-auth/OAuth2 token exchange.",
    },
    {
        "provider_code": "azure_app_service",
        "name": "Azure (Monitor)",
        "category": "cloud",
        "phase": 7,
        "requires_base_url": False,
        "auth_method": "Entra ID OAuth2 Client Credentials",
        "required_permissions": ["Monitoring Reader"],
        "rate_limit": "ARM throttling headers",
        "available_metrics": ["cpu_pct", "ram_pct", "http_5xx", "response_time_ms", "db_connections"],
        "unavailable_metrics": ["product_analytics"],
        "docs_url": "https://learn.microsoft.com/en-us/rest/api/monitor/",
        "notes": "Requires tenant_id, client_id, client_secret & subscription_id.",
    },
]

CAPABILITY_BY_CODE: dict[str, dict[str, Any]] = {}
for _cap in PROVIDER_CAPABILITIES:
    _wiz = PROVIDER_WIZARD_SCHEMAS.get(_cap["provider_code"], {})
    _gid = _wiz.get("group_id", "observability")
    _gmeta = next((g for g in PROVIDER_GROUPS if g["id"] == _gid), {"label": "Observability"})
    _cap["group_id"] = _gid
    _cap["group_label"] = _gmeta["label"]
    _cap["short_description"] = _wiz.get("short_description", _cap.get("notes", ""))
    _cap["wizard"] = _wiz
    CAPABILITY_BY_CODE[_cap["provider_code"]] = _cap
