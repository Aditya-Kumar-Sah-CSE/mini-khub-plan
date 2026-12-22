export type MonitoringEnvironment = 'prod' | 'staging' | 'dev';
export type MonitoringTimeRange = '1h' | '24h' | '7d' | '30d' | '90d';

export interface MonitoringProviderGroup {
  id: string;
  label: string;
  description: string;
  order: number;
}

export interface MonitoringFieldSchema {
  key: string;
  label: string;
  target: string; // display_name | environment | base_url | external_org | external_project_id | service_name | credentials.<key>
  type: 'text' | 'password' | 'url' | 'select' | 'region_select' | 'resource_picker' | string;
  required: boolean;
  placeholder: string;
  help_text: string;
  default?: string;
  options?: Array<{ value: string; label: string }>;
  discover_kind?: string;
  optional_toggle?: boolean;
}

export interface MonitoringProviderWizardSchema {
  group_id: string;
  short_description: string;
  token_create_url: string | null;
  token_button_label: string | null;
  setup_guide_url: string | null;
  setup_steps: string[];
  security_warning: string;
  supports_discovery: boolean;
  supports_live_verification: boolean;
  requires_credentials: boolean;
  integration_note?: string;
  fields: MonitoringFieldSchema[];
}

export interface MonitoringProviderCapability {
  provider_code: string;
  name: string;
  category: string;
  phase?: number;
  group_id?: string;
  group_label?: string;
  short_description?: string;
  requires_base_url: boolean;
  auth_method: string;
  required_permissions: string[];
  rate_limit: string;
  available_metrics: string[];
  unavailable_metrics: string[];
  docs_url: string;
  notes: string;
  wizard?: MonitoringProviderWizardSchema;
}

export interface OtlpProtocolSupport {
  supported: boolean;
  content_type: string;
  endpoint_pattern?: string;
  notes: string;
}

export interface MonitoringCapabilitiesPayload {
  groups?: MonitoringProviderGroup[];
  providers: MonitoringProviderCapability[];
  otlp_protocols: {
    otlp_http_json: OtlpProtocolSupport;
    otlp_http_protobuf: OtlpProtocolSupport;
    otlp_grpc: OtlpProtocolSupport;
  };
  retention_policy: {
    max_log_entries_per_project: number;
    max_traces_per_project: number;
    max_metric_points_per_series: number;
    retention_days_default: number;
    clock_skew_tolerance_seconds: number;
  };
  security: {
    rate_limiter: string;
    grafana_access_mode: string;
    dedicated_encryption_key: boolean;
    secret_storage_note: string;
  };
}

export interface MonitoringConnection {
  id: number;
  project_id: number;
  provider_id: number | null;
  provider_code: string;
  provider_name: string;
  category: string;
  environment: MonitoringEnvironment;
  display_name: string;
  base_url: string | null;
  external_org: string | null;
  external_project_id: string | null;
  service_name: string | null;
  credentials_configured: boolean;
  credentials_updated_at: string | null;
  has_active_ingest_token: boolean;
  ingest_token_prefix: string | null;
  status: 'connected' | 'configured' | 'not_configured' | 'error' | 'pending_phase' | string;
  poll_interval_minutes: number;
  last_sync_at: string | null;
  last_error: string | null;
  capabilities: Partial<MonitoringProviderCapability>;
  enabled: boolean;
  created_at: string | null;
  updated_at: string | null;
  newly_generated_ingest_token?: string;
}

export interface MonitoringMetricValue {
  value: number;
  unit: string | null;
  provider_code: string;
  is_sampled: boolean;
  sample_rate: number | null;
  recorded_at: string | null;
  source_ref: string | null;
}

export interface MonitoringOverviewPayload {
  project_id: number;
  project_name: string;
  time_range: MonitoringTimeRange;
  environment: string;
  health_status: 'no_sources' | 'awaiting_data' | 'healthy' | 'degraded' | 'critical' | string;
  connected_count: number;
  connections: MonitoringConnection[];
  metrics: Record<string, MonitoringMetricValue | null>;
  latest_deployment: {
    id: number;
    provider_code: string;
    status: string;
    commit_sha: string | null;
    branch: string | null;
    release_tag: string | null;
    deployed_at: string | null;
    url: string | null;
  } | null;
  open_incidents_count: number;
  deployments_count?: number;
  logs_count?: number;
  traces_count?: number;
  product_analytics?: {
    visitors: number | null;
    active_users: number | null;
    sessions: number | null;
    total_events: number | null;
    fetched_at: string | null;
  } | null;
  recent_correlations: Array<{
    id: number;
    title: string;
    confidence: string;
    evidence_summary: string;
    clock_skew_tolerance_seconds: number;
    sampling_note: string | null;
    window_start: string | null;
    window_end: string | null;
  }>;
  clock_skew_tolerance_seconds: number;
  retention_policy: {
    max_logs: number;
    max_traces: number;
    max_metric_points_per_series: number;
    retention_days: number;
  };
  note?: string;
}

export interface MonitoringConnectionCreatePayload {
  provider_code: string;
  environment: MonitoringEnvironment;
  display_name: string;
  base_url?: string | null;
  external_org?: string | null;
  external_project_id?: string | null;
  service_name?: string | null;
  poll_interval_minutes?: number;
  credentials?: Record<string, string>;
  enabled?: boolean;
  verify_on_save?: boolean;
  save_as_pending?: boolean;
}

export interface MonitoringConnectionUpdatePayload {
  display_name?: string;
  environment?: MonitoringEnvironment;
  base_url?: string | null;
  external_org?: string | null;
  external_project_id?: string | null;
  service_name?: string | null;
  poll_interval_minutes?: number;
  credentials?: Record<string, string>;
  enabled?: boolean;
  verify_on_save?: boolean;
}

export interface MonitoringDiscoveredResourceOption {
  value: string;
  label: string;
  meta?: string | null;
  environments?: string[];
}

export interface MonitoringDiscoverResponse {
  ok: boolean;
  error_code: string;
  account_label: string | null;
  resources: Record<string, MonitoringDiscoveredResourceOption[]>;
  message: string;
}

export interface MonitoringVerifyResponse {
  ok: boolean;
  status: string;
  error_code: string;
  message: string;
  details: Record<string, unknown>;
  checked_at?: string | null;
}

export interface MonitoringConnectionTestResult {
  ok: boolean;
  status: string;
  error_code?: string;
  message: string;
  checked_at?: string | null;
}

export interface MonitoringSyncResult {
  ok: boolean;
  status: string;
  message: string;
  deployments_saved: number;
  metrics_saved: number;
  incidents_saved?: number;
  logs_saved?: number;
  traces_saved?: number;
  unavailable_reasons: string[];
  synced_at?: string | null;
}

export interface MonitoringDeploymentItem {
  id: number;
  connection_id: number;
  provider_code: string;
  provider_name: string;
  environment: string;
  service_name: string | null;
  external_deploy_id: string;
  commit_sha: string | null;
  commit_message: string | null;
  branch: string | null;
  release_tag: string | null;
  status: 'ready' | 'failed' | 'building' | 'queued' | 'cancelled' | 'unknown' | string;
  url: string | null;
  raw_source_url: string | null;
  duration_seconds: number | null;
  deployed_at: string | null;
}

export interface MonitoringDeploymentsResponse {
  items: MonitoringDeploymentItem[];
  total: number;
  time_range: MonitoringTimeRange;
  environment: string;
  provider: string;
  connected_deploy_sources: MonitoringConnection[];
}

export interface MonitoringIncidentItem {
  id: number;
  connection_id: number;
  provider_code: string;
  provider_name: string;
  environment: string;
  service_name: string | null;
  external_id: string;
  incident_type: string;
  severity: 'critical' | 'warning' | 'info' | string;
  status: 'open' | 'acknowledged' | 'resolved' | string;
  title: string;
  message: string | null;
  affected_users: number | null;
  event_count: number | null;
  release_tag: string | null;
  first_seen_at: string | null;
  last_seen_at: string | null;
  resolved_at: string | null;
  linked_task_id: number | null;
  source_url: string | null;
}

export interface MonitoringIncidentsResponse {
  items: MonitoringIncidentItem[];
  total: number;
  open_count: number;
  time_range: MonitoringTimeRange;
  environment: string;
  status_filter: string;
  severity_filter: string;
  connected_incident_sources: MonitoringConnection[];
}

export interface CreateIncidentTaskResponse {
  already_exists: boolean;
  incident_id: number;
  task_id: number;
  title: string;
}

export interface MonitoringLogItem {
  id: number;
  provider_code: string;
  environment: string;
  service_name: string | null;
  level: string;
  message: string;
  trace_id: string | null;
  attributes: Record<string, unknown>;
  logged_at: string | null;
}

export interface MonitoringLogsResponse {
  items: MonitoringLogItem[];
  total: number;
  time_range: MonitoringTimeRange;
  environment: string;
}

export interface MonitoringTraceSpan {
  span_id: string;
  parent_span_id: string | null;
  name: string;
  duration_ms: number | null;
  is_error: boolean;
  is_db: boolean;
  attributes: Record<string, unknown>;
}

export interface MonitoringTraceItem {
  id: number;
  provider_code: string;
  environment: string;
  service_name: string | null;
  trace_id: string;
  root_span_name: string | null;
  http_method: string | null;
  http_route: string | null;
  http_status: number | null;
  duration_ms: number | null;
  db_duration_ms: number | null;
  span_count: number;
  is_error: boolean;
  is_sampled: boolean;
  sample_rate: number | null;
  spans: MonitoringTraceSpan[];
  started_at: string | null;
}

export interface MonitoringTracesResponse {
  items: MonitoringTraceItem[];
  total: number;
  time_range: MonitoringTimeRange;
  environment: string;
}

export interface GrafanaDashboardSummary {
  uid: string;
  title: string;
  folder_title: string;
  tags: string[];
  proxy_only: boolean;
}

export interface GrafanaDashboardsResponse {
  items: GrafanaDashboardSummary[];
  total: number;
  proxy_mode: string;
}

export interface PrometheusQueryResponse {
  result_type: string;
  results: Array<Record<string, unknown>>;
  truncated: boolean;
}

export interface MonitoringAnalyticsSnapshot {
  id: number;
  environment: string;
  window_label: string;
  visitors: number | null;
  active_users: number | null;
  sessions: number | null;
  total_events: number | null;
  top_events: Array<{ event: string; count: number }>;
  retention: Record<string, unknown>;
  fetched_at: string | null;
}

export interface MonitoringAnalyticsResponse {
  latest: MonitoringAnalyticsSnapshot | null;
  history: MonitoringAnalyticsSnapshot[];
  connected_analytics_sources: MonitoringConnection[];
}

