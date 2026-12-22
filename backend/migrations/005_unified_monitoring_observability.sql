-- Additive, non-destructive PostgreSQL migration for Unified Monitoring & Observability (Phase 1).
-- Does NOT modify existing projects, features, tasks, payments, or infrastructure_* tables.

CREATE TABLE IF NOT EXISTS monitoring_rate_limit_buckets (
  id SERIAL PRIMARY KEY,
  bucket_key VARCHAR(180) NOT NULL,
  hit_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_mon_rl_key_hit
  ON monitoring_rate_limit_buckets(bucket_key, hit_at);

CREATE TABLE IF NOT EXISTS project_monitoring_connections (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider_id INTEGER NULL REFERENCES infrastructure_provider_catalog(id) ON DELETE SET NULL,
  provider_code VARCHAR(60) NOT NULL,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  display_name VARCHAR(140) NOT NULL,
  base_url VARCHAR(500) NULL,
  external_org VARCHAR(160) NULL,
  external_project_id VARCHAR(160) NULL,
  service_name VARCHAR(160) NULL,
  encrypted_credentials TEXT NULL,
  credentials_configured BOOLEAN NOT NULL DEFAULT FALSE,
  credentials_updated_at TIMESTAMP NULL,
  ingest_token_hash VARCHAR(128) NULL,
  ingest_token_prefix VARCHAR(24) NULL,
  ingest_token_revoked_at TIMESTAMP NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'not_configured',
  poll_interval_minutes INTEGER NOT NULL DEFAULT 15,
  last_sync_at TIMESTAMP NULL,
  last_error TEXT NULL,
  capabilities_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_mon_conn_proj_env
  ON project_monitoring_connections(project_id, environment, provider_code);
CREATE INDEX IF NOT EXISTS idx_mon_conn_ingest_hash
  ON project_monitoring_connections(ingest_token_hash);

CREATE TABLE IF NOT EXISTS monitoring_metric_points (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES project_monitoring_connections(id) ON DELETE CASCADE,
  provider_code VARCHAR(60) NOT NULL,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  service_name VARCHAR(160) NULL,
  metric_name VARCHAR(80) NOT NULL,
  value NUMERIC(18, 4) NOT NULL,
  unit VARCHAR(30) NULL,
  is_sampled BOOLEAN NOT NULL DEFAULT FALSE,
  sample_rate NUMERIC(6, 4) NULL,
  labels_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_ref VARCHAR(500) NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_mon_metric_proj_env_name_ts
  ON monitoring_metric_points(project_id, environment, metric_name, recorded_at);

CREATE TABLE IF NOT EXISTS monitoring_deployments (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES project_monitoring_connections(id) ON DELETE CASCADE,
  provider_code VARCHAR(60) NOT NULL,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  service_name VARCHAR(160) NULL,
  external_deploy_id VARCHAR(160) NOT NULL,
  commit_sha VARCHAR(80) NULL,
  commit_message TEXT NULL,
  branch VARCHAR(120) NULL,
  release_tag VARCHAR(120) NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'unknown',
  url VARCHAR(500) NULL,
  duration_seconds INTEGER NULL,
  deployed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  raw_source_url VARCHAR(500) NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT uq_mon_deploy_conn_ext UNIQUE (connection_id, external_deploy_id)
);
CREATE INDEX IF NOT EXISTS idx_mon_deploy_proj_env_ts
  ON monitoring_deployments(project_id, environment, deployed_at);

CREATE TABLE IF NOT EXISTS monitoring_incidents (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES project_monitoring_connections(id) ON DELETE CASCADE,
  provider_code VARCHAR(60) NOT NULL,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  service_name VARCHAR(160) NULL,
  external_id VARCHAR(160) NOT NULL,
  incident_type VARCHAR(30) NOT NULL DEFAULT 'error',
  severity VARCHAR(20) NOT NULL DEFAULT 'warning',
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  title VARCHAR(250) NOT NULL,
  message TEXT NULL,
  affected_users INTEGER NULL,
  event_count INTEGER NULL,
  release_tag VARCHAR(120) NULL,
  first_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP NULL,
  linked_task_id INTEGER NULL REFERENCES tasks(id) ON DELETE SET NULL,
  source_url VARCHAR(500) NULL,
  CONSTRAINT uq_mon_incident_conn_ext UNIQUE (connection_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_mon_inc_proj_env_status
  ON monitoring_incidents(project_id, environment, status);

CREATE TABLE IF NOT EXISTS monitoring_log_entries (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES project_monitoring_connections(id) ON DELETE CASCADE,
  provider_code VARCHAR(60) NOT NULL,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  service_name VARCHAR(160) NULL,
  level VARCHAR(20) NOT NULL DEFAULT 'info',
  message TEXT NOT NULL,
  trace_id VARCHAR(100) NULL,
  attributes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  logged_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_mon_logs_proj_env_ts
  ON monitoring_log_entries(project_id, environment, logged_at);

CREATE TABLE IF NOT EXISTS monitoring_traces (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES project_monitoring_connections(id) ON DELETE CASCADE,
  provider_code VARCHAR(60) NOT NULL,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  service_name VARCHAR(160) NULL,
  trace_id VARCHAR(100) NOT NULL,
  root_span_name VARCHAR(200) NULL,
  http_method VARCHAR(16) NULL,
  http_route VARCHAR(250) NULL,
  http_status INTEGER NULL,
  duration_ms NUMERIC(12, 2) NULL,
  db_duration_ms NUMERIC(12, 2) NULL,
  span_count INTEGER NOT NULL DEFAULT 1,
  is_error BOOLEAN NOT NULL DEFAULT FALSE,
  is_sampled BOOLEAN NOT NULL DEFAULT TRUE,
  sample_rate NUMERIC(6, 4) NULL,
  spans_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_mon_trace_conn_tid UNIQUE (connection_id, trace_id)
);
CREATE INDEX IF NOT EXISTS idx_mon_traces_proj_env_ts
  ON monitoring_traces(project_id, environment, started_at);

CREATE TABLE IF NOT EXISTS monitoring_product_analytics (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  connection_id INTEGER NOT NULL REFERENCES project_monitoring_connections(id) ON DELETE CASCADE,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  window_label VARCHAR(20) NOT NULL DEFAULT '24h',
  visitors INTEGER NULL,
  active_users INTEGER NULL,
  sessions INTEGER NULL,
  total_events INTEGER NULL,
  top_events_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  retention_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS monitoring_correlations (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  environment VARCHAR(20) NOT NULL DEFAULT 'prod',
  correlation_type VARCHAR(50) NOT NULL,
  confidence VARCHAR(20) NOT NULL DEFAULT 'weak',
  title VARCHAR(250) NOT NULL,
  evidence_summary TEXT NOT NULL,
  evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  clock_skew_tolerance_seconds INTEGER NOT NULL DEFAULT 120,
  sampling_note TEXT NULL,
  window_start TIMESTAMP NOT NULL,
  window_end TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_mon_corr_proj_env_ts
  ON monitoring_correlations(project_id, environment, window_start);

