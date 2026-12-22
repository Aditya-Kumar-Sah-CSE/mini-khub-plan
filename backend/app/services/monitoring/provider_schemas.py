"""Authoritative 6-group, 15-provider dynamic connection wizard schemas.

Security rules:
- All token_create_url and setup_guide_url values are verified OFFICIAL provider URLs.
- Zero credentials or tokens are ever placed in URL query strings.
- Every provider exposes ONLY the fields genuinely relevant to its integration.
"""

from __future__ import annotations

from typing import Any

PROVIDER_GROUPS: list[dict[str, Any]] = [
    {
        "id": "source_deploy",
        "label": "Source Control & Deployment",
        "description": "Track repository activity, deployments, commits, and build status.",
        "order": 1,
    },
    {
        "id": "errors",
        "label": "Error Monitoring",
        "description": "Capture runtime exceptions, affected users, and release regressions.",
        "order": 2,
    },
    {
        "id": "observability",
        "label": "Observability",
        "description": "Ingest OpenTelemetry signals and proxy Grafana, Prometheus, Loki, or Tempo.",
        "order": 3,
    },
    {
        "id": "analytics",
        "label": "Product Analytics",
        "description": "Read visitors, active users, sessions, and top product events.",
        "order": 4,
    },
    {
        "id": "uptime",
        "label": "Uptime Monitoring",
        "description": "Monitor availability status pages and response times.",
        "order": 5,
    },
    {
        "id": "cloud",
        "label": "Cloud Monitoring",
        "description": "Connect AWS, Google Cloud, or Azure infrastructure metrics.",
        "order": 6,
    },
]


def _field(
    key: str,
    label: str,
    target: str,
    field_type: str = "text",
    *,
    required: bool = True,
    placeholder: str = "",
    help_text: str = "",
    default: str | None = None,
    options: list[dict[str, str]] | None = None,
    discover_kind: str | None = None,
    optional_toggle: bool = False,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "key": key,
        "label": label,
        "target": target,
        "type": field_type,
        "required": required,
        "placeholder": placeholder,
        "help_text": help_text,
    }
    if default is not None:
        out["default"] = default
    if options is not None:
        out["options"] = options
    if discover_kind is not None:
        out["discover_kind"] = discover_kind
    if optional_toggle:
        out["optional_toggle"] = True
    return out


_ENV_OPTIONS = [
    {"value": "prod", "label": "Production"},
    {"value": "staging", "label": "Staging"},
    {"value": "dev", "label": "Development"},
]


PROVIDER_WIZARD_SCHEMAS: dict[str, dict[str, Any]] = {
    "github": {
        "group_id": "source_deploy",
        "short_description": "Repository deployments, commits, releases, and workflow status.",
        "token_create_url": "https://github.com/settings/personal-access-tokens/new",
        "token_button_label": "Generate GitHub Token",
        "setup_guide_url": "https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens",
        "setup_steps": [
            "Click Generate GitHub Token to open GitHub fine-grained token settings.",
            "Choose Only select repositories and pick the target repository.",
            "Under Repository permissions, grant read-only access to Contents, Deployments, and Actions (Metadata is required automatically).",
            "Do NOT enable write or admin permissions.",
            "Generate the token, copy it, and paste it into Step 2 below.",
        ],
        "security_warning": "Use a fine-grained read-only token scoped to one repository. BuildFlow encrypts it at rest with Fernet and never exposes it after saving.",
        "supports_discovery": True,
        "supports_live_verification": True,
        "requires_credentials": True,
        "integration_note": "Read-only fine-grained PAT is used today (GitHub App / OAuth flow is not configured on this server).",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Main App Repo"),
            _field(
                "api_token",
                "Fine-Grained Personal Access Token",
                "credentials.api_token",
                "password",
                placeholder="github_pat_...",
                help_text="Read-only permissions: Metadata, Contents, Deployments, Actions.",
            ),
            _field(
                "external_project_id",
                "Repository (owner/repo)",
                "external_project_id",
                "resource_picker",
                placeholder="owner/repository",
                help_text="Click Load Repositories after entering your token, or enter owner/repo manually.",
                discover_kind="repos",
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "vercel": {
        "group_id": "source_deploy",
        "short_description": "Frontend deployments, commit SHAs, build durations, and live status.",
        "token_create_url": "https://vercel.com/account/settings/tokens",
        "token_button_label": "Generate Vercel Token",
        "setup_guide_url": "https://vercel.com/docs/rest-api",
        "setup_steps": [
            "Open Vercel Account Tokens in a new tab.",
            "Create a token scoped to the target team or project (avoid unnecessary full-account scope).",
            "Copy the generated token and paste it below.",
            "Click Load Teams & Projects to select your project without typing IDs manually.",
        ],
        "security_warning": "Scope tokens to a specific team/project whenever available. Tokens are encrypted at rest and never returned to the browser.",
        "supports_discovery": True,
        "supports_live_verification": True,
        "requires_credentials": True,
        "integration_note": "Runtime logs and Web Analytics depend on Vercel plan/Log Drains; deployments API works on all plans.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Web Frontend (Vercel)"),
            _field(
                "api_token",
                "Vercel Access Token",
                "credentials.api_token",
                "password",
                placeholder="Paste your Vercel token",
                help_text="Read-only access to deployments and project metadata.",
            ),
            _field(
                "external_org",
                "Team (optional)",
                "external_org",
                "resource_picker",
                required=False,
                placeholder="Personal account (auto-detected)",
                help_text="Load teams to pick a team scope, or leave blank for your personal account.",
                discover_kind="teams",
            ),
            _field(
                "external_project_id",
                "Project",
                "external_project_id",
                "resource_picker",
                required=False,
                placeholder="Select a Vercel project",
                help_text="Click Load Projects after pasting your token to choose from your accessible projects.",
                discover_kind="projects",
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "render": {
        "group_id": "source_deploy",
        "short_description": "Backend service deployments, live states, and build history.",
        "token_create_url": "https://dashboard.render.com/u/settings#api-keys",
        "token_button_label": "Generate Render API Key",
        "setup_guide_url": "https://render.com/docs/api",
        "setup_steps": [
            "Open Render Account Settings → API Keys.",
            "Click Create API Key and choose the intended workspace.",
            "Select Read-only permissions when available.",
            "Copy the key and paste it below, then click Load Workspaces & Services.",
        ],
        "security_warning": "Store only a read-only API key where supported. Never paste production credentials into URLs or public tickets.",
        "supports_discovery": True,
        "supports_live_verification": True,
        "requires_credentials": True,
        "integration_note": "Deploy history is available via /v1/services/{id}/deploys; granular APM metrics depend on Render plan.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., FastAPI Backend (Render)"),
            _field(
                "api_token",
                "Render API Key",
                "credentials.api_token",
                "password",
                placeholder="rnd_...",
                help_text="Used server-side only to read workspaces and deployments.",
            ),
            _field(
                "external_org",
                "Workspace (optional)",
                "external_org",
                "resource_picker",
                required=False,
                placeholder="Select workspace",
                discover_kind="workspaces",
            ),
            _field(
                "external_project_id",
                "Render Service",
                "external_project_id",
                "resource_picker",
                placeholder="srv-...",
                help_text="Load services after entering your API key to pick directly from a list.",
                discover_kind="services",
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "railway": {
        "group_id": "source_deploy",
        "short_description": "GraphQL v2 deployment history and service metadata on Railway.",
        "token_create_url": "https://railway.com/account/tokens",
        "token_button_label": "Generate Railway Token",
        "setup_guide_url": "https://docs.railway.com/guides/public-api",
        "setup_steps": [
            "Open Railway Account / Workspace Tokens.",
            "Create a token scoped to the intended project or workspace.",
            "Copy the token and paste it below.",
            "Click Load Projects & Environments to select your target project.",
        ],
        "security_warning": "BuildFlow executes strictly read-only GraphQL queries (zero mutations or redeploys).",
        "supports_discovery": True,
        "supports_live_verification": True,
        "requires_credentials": True,
        "integration_note": "Deployment status and commit metadata are retrieved via Railway GraphQL v2; deep APM spans are unavailable.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Railway Worker"),
            _field(
                "api_token",
                "Railway API Token",
                "credentials.api_token",
                "password",
                placeholder="Paste your Railway token",
                help_text="Account, workspace, or project token for read-only GraphQL queries.",
            ),
            _field(
                "external_project_id",
                "Railway Project",
                "external_project_id",
                "resource_picker",
                placeholder="Select a Railway project",
                discover_kind="projects",
            ),
            _field(
                "service_name",
                "Railway Environment / Service (optional)",
                "service_name",
                "text",
                required=False,
                placeholder="e.g., production",
                help_text="Populated automatically when choosing a discovered project environment.",
            ),
            _field("environment", "BuildFlow Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "sentry": {
        "group_id": "errors",
        "short_description": "Error issues, affected users, event counts, and release tracking.",
        "token_create_url": "https://sentry.io/settings/account/api/auth-tokens/",
        "token_button_label": "Generate Sentry Token",
        "setup_guide_url": "https://docs.sentry.io/api/",
        "setup_steps": [
            "Open Sentry Authentication Tokens settings.",
            "Create a token with only project:read, event:read, and org:read permissions.",
            "Copy the token and paste it below.",
            "Click Load Organizations & Projects to choose your org and project slugs.",
        ],
        "security_warning": "Grant read-only scopes only (project:read, event:read, org:read). Do not grant write/admin scopes.",
        "supports_discovery": True,
        "supports_live_verification": True,
        "requires_credentials": True,
        "integration_note": "Performance latency requires Sentry Performance tracing enabled on the target project.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Production Errors"),
            _field(
                "api_token",
                "Sentry Auth Token",
                "credentials.api_token",
                "password",
                placeholder="sntrys_...",
                help_text="Scopes: project:read, event:read, org:read.",
            ),
            _field(
                "external_org",
                "Organization",
                "external_org",
                "resource_picker",
                placeholder="my-org-slug",
                discover_kind="orgs",
            ),
            _field(
                "external_project_id",
                "Project",
                "external_project_id",
                "resource_picker",
                placeholder="my-project-slug",
                discover_kind="projects",
            ),
            _field(
                "base_url",
                "Self-Hosted Sentry URL (optional)",
                "base_url",
                "url",
                required=False,
                placeholder="https://sentry.io (default)",
                help_text="Leave blank for Sentry Cloud (sentry.io). Must be HTTPS.",
                optional_toggle=True,
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "opentelemetry": {
        "group_id": "observability",
        "short_description": "Native OTLP/HTTP JSON receiver for traces, metrics, and scrubbed logs.",
        "token_create_url": None,
        "token_button_label": None,
        "setup_guide_url": "https://opentelemetry.io/docs/specs/otlp/",
        "setup_steps": [
            "Choose a Connection Name and Environment below — BuildFlow itself is the OTLP receiver.",
            "Click Generate Ingest Token & Connect; BuildFlow creates a SHA-256 hashed push token.",
            "Copy the OTLP endpoint URL and one-time token into your app's environment variables.",
            "Export telemetry via OTLP/HTTP JSON (application/json).",
        ],
        "security_warning": "No external provider token is needed. The generated ingest token is shown once and stored strictly as a SHA-256 hash.",
        "supports_discovery": False,
        "supports_live_verification": True,
        "requires_credentials": False,
        "integration_note": "OTLP/HTTP JSON is supported natively. Protobuf returns HTTP 415 unless opentelemetry-proto is installed; gRPC is not supported on standard HTTP PaaS.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Backend OTel Ingest"),
            _field("environment", "Environment", "environment", "select", required=True, default="prod", options=_ENV_OPTIONS),
            _field(
                "service_name",
                "Default Service Name (optional)",
                "service_name",
                "text",
                required=False,
                placeholder="e.g., api-server",
                help_text="Used when incoming spans/logs omit service.name.",
            ),
        ],
    },
    "grafana_cloud": {
        "group_id": "observability",
        "short_description": "Server-side proxied Grafana dashboard inventory and datasource metadata.",
        "token_create_url": "https://grafana.com/docs/grafana/latest/administration/service-accounts/",
        "token_button_label": "Service Accounts Guide",
        "setup_guide_url": "https://grafana.com/docs/grafana/latest/developers/http_api/",
        "setup_steps": [
            "Open your Grafana Administration → Users and access → Service accounts.",
            "Create a service account with the Viewer role (minimum read permissions).",
            "Generate a service account token and copy it.",
            "Enter your HTTPS Grafana instance URL and token below.",
        ],
        "security_warning": "Grafana service account tokens NEVER reach the browser. All dashboard and datasource requests proxy strictly through BuildFlow's backend.",
        "supports_discovery": True,
        "supports_live_verification": True,
        "requires_credentials": True,
        "integration_note": "Direct browser token embeds are intentionally disabled. Note: having Grafana does not automatically expose Loki or Tempo endpoints.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Prod Grafana"),
            _field(
                "base_url",
                "Grafana Instance URL",
                "base_url",
                "url",
                placeholder="https://your-org.grafana.net",
                help_text="Must be HTTPS and publicly routable (SSRF-checked).",
            ),
            _field(
                "api_token",
                "Service Account Token",
                "credentials.api_token",
                "password",
                placeholder="glsa_...",
                help_text="Viewer role service account token (server-side proxy only).",
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "prometheus": {
        "group_id": "observability",
        "short_description": "Bounded PromQL aggregate queries (CPU, RAM, uptime) via HTTPS proxy.",
        "token_create_url": None,
        "token_button_label": None,
        "setup_guide_url": "https://prometheus.io/docs/prometheus/latest/querying/api/",
        "setup_steps": [
            "Find your HTTPS Prometheus server URL (e.g., Grafana Cloud Prometheus endpoint or reverse-proxied self-hosted Prometheus).",
            "Do not expose unauthenticated Prometheus publicly; add Bearer token auth if your proxy requires it.",
            "Click Verify & Connect — BuildFlow runs a safe read-only 'up' query.",
        ],
        "security_warning": "BuildFlow executes bounded aggregate queries only and never mirrors your entire Prometheus TSDB.",
        "supports_discovery": False,
        "supports_live_verification": True,
        "requires_credentials": False,
        "integration_note": "Leave authentication blank only for protected endpoints reachable through an allow-listed gateway.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Prod Prometheus"),
            _field(
                "base_url",
                "Prometheus Endpoint URL",
                "base_url",
                "url",
                placeholder="https://prometheus.example.com",
                help_text="Root HTTPS URL supporting /api/v1/query.",
            ),
            _field(
                "api_token",
                "Bearer Token (optional)",
                "credentials.api_token",
                "password",
                required=False,
                placeholder="Leave blank if not required",
                optional_toggle=True,
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "loki": {
        "group_id": "observability",
        "short_description": "Bounded recent log excerpts with Bearer/Basic redaction (max 500/project).",
        "token_create_url": None,
        "token_button_label": None,
        "setup_guide_url": "https://grafana.com/docs/loki/latest/reference/loki-http-api/",
        "setup_steps": [
            "Copy your Loki endpoint URL from Grafana Cloud Connections or your self-hosted stack.",
            "Add your Tenant / Org ID (X-Scope-OrgID) if multi-tenant or using Grafana Cloud.",
            "Add a read-only Bearer token (or optional proxy credentials) and verify via /loki/api/v1/labels.",
        ],
        "security_warning": "Only bounded recent excerpts (max 500 logs/project) are cached; Authorization/Bearer strings are scrubbed.",
        "supports_discovery": False,
        "supports_live_verification": True,
        "requires_credentials": False,
        "integration_note": "Do not assume every Grafana instance includes Loki; verify your Loki base URL explicitly.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Prod Loki Logs"),
            _field(
                "base_url",
                "Loki Endpoint URL",
                "base_url",
                "url",
                placeholder="https://logs-prod-001.grafana.net",
                help_text="HTTPS endpoint exposing /loki/api/v1/labels and /query_range.",
            ),
            _field(
                "external_org",
                "Tenant / Org ID (X-Scope-OrgID, optional)",
                "external_org",
                "text",
                required=False,
                placeholder="e.g., 123456 or tenant-1",
            ),
            _field(
                "api_token",
                "API Token (optional)",
                "credentials.api_token",
                "password",
                required=False,
                placeholder="Paste Loki read token",
                optional_toggle=True,
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "tempo": {
        "group_id": "observability",
        "short_description": "Bounded distributed trace summaries preserving sampling metadata.",
        "token_create_url": None,
        "token_button_label": None,
        "setup_guide_url": "https://grafana.com/docs/tempo/latest/api_docs/",
        "setup_steps": [
            "Locate your Tempo HTTP query endpoint from Grafana Cloud or your self-hosted Helm/Docker stack.",
            "Add your Tenant / Org ID (X-Scope-OrgID) if multi-tenant.",
            "Paste a read-only token if required, then verify via /api/search.",
        ],
        "security_warning": "Only bounded trace summaries (max 200 traces/project) are cached; full trace storage remains in Tempo.",
        "supports_discovery": False,
        "supports_live_verification": True,
        "requires_credentials": False,
        "integration_note": "Do not assume every Grafana instance includes Tempo; specify the dedicated Tempo endpoint.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Prod Tempo Traces"),
            _field(
                "base_url",
                "Tempo Endpoint URL",
                "base_url",
                "url",
                placeholder="https://tempo-prod-001.grafana.net",
                help_text="HTTPS endpoint exposing /api/search.",
            ),
            _field(
                "external_org",
                "Tenant / Org ID (X-Scope-OrgID, optional)",
                "external_org",
                "text",
                required=False,
                placeholder="e.g., tenant-1",
            ),
            _field(
                "api_token",
                "API Token (optional)",
                "credentials.api_token",
                "password",
                required=False,
                placeholder="Paste Tempo read token",
                optional_toggle=True,
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "posthog": {
        "group_id": "analytics",
        "short_description": "Real visitors, active users, sessions, and top events via read-only HogQL.",
        "token_create_url": "https://us.posthog.com/settings/user-api-keys",
        "token_button_label": "Generate PostHog Key",
        "setup_guide_url": "https://posthog.com/docs/api/query",
        "setup_steps": [
            "Open PostHog → Personal API Keys (use EU host if your project is in EU Cloud).",
            "Create a narrowly scoped key with query:read and insight:read.",
            "Choose your region/host below, enter your numeric Project ID, and paste the key.",
        ],
        "security_warning": "Personal API Keys are encrypted at rest and never exposed in frontend code. BuildFlow executes read-only HogQL SELECT queries only.",
        "supports_discovery": False,
        "supports_live_verification": True,
        "requires_credentials": True,
        "integration_note": "Supports US Cloud, EU Cloud, or HTTPS self-hosted PostHog instances.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., PostHog Prod Analytics"),
            _field(
                "base_url",
                "Region / Instance Host",
                "base_url",
                "region_select",
                default="https://us.posthog.com",
                options=[
                    {"value": "https://us.posthog.com", "label": "PostHog US Cloud (us.posthog.com)"},
                    {"value": "https://eu.posthog.com", "label": "PostHog EU Cloud (eu.posthog.com)"},
                    {"value": "custom", "label": "Self-hosted HTTPS URL"},
                ],
                help_text="Pick your PostHog cloud region or choose self-hosted.",
            ),
            _field(
                "external_project_id",
                "Numeric Project ID",
                "external_project_id",
                "text",
                placeholder="e.g., 42001",
                help_text="Found in PostHog Project Settings → Project ID.",
            ),
            _field(
                "api_token",
                "Personal API Key",
                "credentials.api_token",
                "password",
                placeholder="phx_...",
                help_text="Minimum scopes: query:read, insight:read.",
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "uptime_kuma": {
        "group_id": "uptime",
        "short_description": "Status-page heartbeat JSON uptime % and response ping tracking.",
        "token_create_url": None,
        "token_button_label": None,
        "setup_guide_url": "https://github.com/louislam/uptime-kuma/wiki",
        "setup_steps": [
            "Open your Uptime Kuma dashboard and create (or pick) a Status Page.",
            "Copy the HTTPS instance URL (without trailing slash) and the Status Page slug.",
            "Paste them below — no generic API token is needed for public status-page heartbeats.",
        ],
        "security_warning": "Uptime Kuma has no official stable read-only REST API for historical incident logs (Socket.IO only). Do not rely on fake API tokens.",
        "supports_discovery": False,
        "supports_live_verification": True,
        "requires_credentials": False,
        "integration_note": "Supported mechanism: public status-page heartbeat JSON (/api/status-page/heartbeat/<slug>) and Prometheus /metrics parsing.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Prod Status Page"),
            _field(
                "base_url",
                "Uptime Kuma Instance URL",
                "base_url",
                "url",
                placeholder="https://status.example.com",
                help_text="HTTPS root URL of your Uptime Kuma instance.",
            ),
            _field(
                "external_project_id",
                "Status Page Slug",
                "external_project_id",
                "text",
                placeholder="e.g., main-prod",
                help_text="The slug after /status/ in your status page URL.",
            ),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "aws_ec2": {
        "group_id": "cloud",
        "short_description": "CloudWatch CPU, network, DB connections, and ALB metrics (requires boto3).",
        "token_create_url": "https://console.aws.amazon.com/iam/home#/security_credentials",
        "token_button_label": "Open AWS IAM Console",
        "setup_guide_url": "https://docs.aws.amazon.com/AmazonCloudWatch/latest/APIReference/",
        "setup_steps": [
            "Create a dedicated IAM user/role with read-only cloudwatch:GetMetricData permission.",
            "Note your AWS region and target resource ID.",
            "Install optional 'boto3' on the backend to enable live SigV4 CloudWatch polling.",
        ],
        "security_warning": "CloudWatch bills per 1,000 GetMetricData queries after free tier. Keep poll intervals ≥ 15–60 min.",
        "supports_discovery": False,
        "supports_live_verification": False,
        "requires_credentials": True,
        "integration_note": "Prerequisite: boto3 SDK is required for live SigV4 polling. Credentials can be encrypted and stored safely now as Pending Verification.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., AWS Prod CloudWatch"),
            _field("external_org", "AWS Region", "external_org", "text", required=False, placeholder="e.g., ap-south-1"),
            _field("external_project_id", "Resource / Instance ID", "external_project_id", "text", required=False, placeholder="e.g., i-0123456789abcdef"),
            _field("api_token", "IAM Access Key / Credential Bundle", "credentials.api_token", "password", placeholder="Stored encrypted (pending boto3 setup)"),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "gcp_cloud_run": {
        "group_id": "cloud",
        "short_description": "Cloud Monitoring v3 requests, latency, CPU/RAM (requires google-auth).",
        "token_create_url": "https://console.cloud.google.com/iam-admin/serviceaccounts",
        "token_button_label": "Open GCP IAM Console",
        "setup_guide_url": "https://cloud.google.com/monitoring/api/ref_v3/rest",
        "setup_steps": [
            "Open GCP IAM → Service Accounts and create a read-only account.",
            "Assign roles/monitoring.viewer (and optionally roles/logging.viewer).",
            "Install optional 'google-auth' on the backend to activate live OAuth2 polling.",
        ],
        "security_warning": "Never grant Editor/Owner permissions to a monitoring service account.",
        "supports_discovery": False,
        "supports_live_verification": False,
        "requires_credentials": True,
        "integration_note": "Prerequisite: google-auth package is required for live Cloud Monitoring v3 calls. Saving stores credentials encrypted as Pending Verification.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., GCP Cloud Run Prod"),
            _field("external_project_id", "GCP Project ID", "external_project_id", "text", required=False, placeholder="e.g., my-gcp-project-123"),
            _field("api_token", "Service Account JSON", "credentials.api_token", "password", placeholder="Stored encrypted (pending google-auth)"),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
    "azure_app_service": {
        "group_id": "cloud",
        "short_description": "Azure Monitor CPU, RAM, 5xx, and response time (requires Entra ID OAuth2).",
        "token_create_url": "https://portal.azure.com/#view/Microsoft_AAD_IAM/ActiveDirectoryMenuBlade/~/RegisteredApps",
        "token_button_label": "Open Azure Entra Apps",
        "setup_guide_url": "https://learn.microsoft.com/en-us/rest/api/monitor/",
        "setup_steps": [
            "Register a read-only app in Microsoft Entra ID.",
            "Assign the Monitoring Reader role on your target subscription or resource.",
            "Install optional 'azure-identity' on the backend to enable live ARM metrics polling.",
        ],
        "security_warning": "Use Monitoring Reader role only and rotate client secrets regularly.",
        "supports_discovery": False,
        "supports_live_verification": False,
        "requires_credentials": True,
        "integration_note": "Prerequisite: azure-identity SDK & Entra ID credentials required for live polling. Saving stores credentials encrypted as Pending Verification.",
        "fields": [
            _field("display_name", "Connection Name", "display_name", placeholder="e.g., Azure App Service Prod"),
            _field("external_org", "Tenant ID", "external_org", "text", required=False, placeholder="00000000-0000-0000-0000-000000000000"),
            _field("external_project_id", "Subscription / Resource ID", "external_project_id", "text", required=False, placeholder="Subscription or ARM resource ID"),
            _field("api_token", "Client Secret", "credentials.api_token", "password", placeholder="Stored encrypted (pending azure-identity)"),
            _field("environment", "Environment", "environment", "select", required=False, default="prod", options=_ENV_OPTIONS),
        ],
    },
}


def validate_provider_payload(
    provider_code: str,
    *,
    display_name: str,
    base_url: str | None,
    external_org: str | None,
    external_project_id: str | None,
    credentials: dict[str, str] | None,
    has_existing_credentials: bool = False,
) -> tuple[bool, str | None]:
    """Validate provider-specific required inputs before verification or save."""
    schema = PROVIDER_WIZARD_SCHEMAS.get(provider_code)
    if not schema:
        return False, f"Unsupported monitoring provider: {provider_code}"

    if not (display_name or "").strip():
        return False, "Connection name is required."

    vals: dict[str, Any] = {
        "display_name": (display_name or "").strip(),
        "base_url": (base_url or "").strip(),
        "external_org": (external_org or "").strip(),
        "external_project_id": (external_project_id or "").strip(),
    }
    creds = credentials or {}
    for field in schema.get("fields", []):
        if not field.get("required"):
            continue
        target = field["target"]
        if target.startswith("credentials."):
            ck = target.split(".", 1)[1]
            if not has_existing_credentials and not (creds.get(ck) or creds.get("api_token") or "").strip():
                return False, f"{field['label']} is required."
        elif target == "environment":
            continue
        else:
            if not vals.get(target):
                return False, f"{field['label']} is required."

    return True, None

