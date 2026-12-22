-- Complete, standalone, additive, non-destructive PostgreSQL migration
-- for BuildFlow Infrastructure & Cost Intelligence (all 15 tables + upgrade columns).
-- Safe to run on BOTH a fresh Supabase database AND a database that already ran 19c1239.
-- Does NOT modify projects.total_budget, project_features, milestones, payments, or tasks.

CREATE TABLE IF NOT EXISTS infrastructure_service_catalog (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  description TEXT NULL,
  layer VARCHAR(40) NOT NULL DEFAULT 'backend',
  default_billing_unit VARCHAR(30) NOT NULL DEFAULT 'month',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_infrastructure_service_catalog_slug
  ON infrastructure_service_catalog(slug);

CREATE TABLE IF NOT EXISTS infrastructure_provider_catalog (
  id SERIAL PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  service_id INTEGER NOT NULL REFERENCES infrastructure_service_catalog(id) ON DELETE CASCADE,
  service_slug VARCHAR(60) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NULL,
  official_pricing_url VARCHAR(500) NOT NULL,
  adapter_type VARCHAR(40) NOT NULL DEFAULT 'manual',
  supports_api BOOLEAN NOT NULL DEFAULT FALSE,
  regions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  pros_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_infrastructure_provider_catalog_service_id
  ON infrastructure_provider_catalog(service_id);
CREATE INDEX IF NOT EXISTS ix_infrastructure_provider_catalog_service_slug
  ON infrastructure_provider_catalog(service_slug);

CREATE TABLE IF NOT EXISTS infrastructure_pricing_snapshots (
  id SERIAL PRIMARY KEY,
  provider_id INTEGER NOT NULL REFERENCES infrastructure_provider_catalog(id) ON DELETE CASCADE,
  service_slug VARCHAR(60) NOT NULL,
  plan_name VARCHAR(160) NOT NULL,
  sku_code VARCHAR(120) NULL,
  region VARCHAR(80) NOT NULL DEFAULT 'global',
  currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  billing_unit VARCHAR(30) NOT NULL DEFAULT 'month',
  base_price NUMERIC(14, 4) NULL,
  included_quota_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  overage_price NUMERIC(14, 6) NULL,
  overage_unit VARCHAR(40) NULL,
  cpu_spec VARCHAR(80) NULL,
  ram_gb NUMERIC(10, 2) NULL,
  storage_gb NUMERIC(12, 2) NULL,
  bandwidth_gb NUMERIC(12, 2) NULL,
  max_connections INTEGER NULL,
  max_requests_month INTEGER NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'manual',
  source_url VARCHAR(500) NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  last_fetched_at TIMESTAMP NULL,
  last_verified_at TIMESTAMP NULL,
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_infra_price_provider_service
  ON infrastructure_pricing_snapshots(provider_id, service_slug);
CREATE INDEX IF NOT EXISTS idx_infra_price_plan_region
  ON infrastructure_pricing_snapshots(provider_id, plan_name, region);
CREATE INDEX IF NOT EXISTS ix_infrastructure_pricing_snapshots_sku_code
  ON infrastructure_pricing_snapshots(sku_code);

CREATE TABLE IF NOT EXISTS infrastructure_fx_rates (
  id SERIAL PRIMARY KEY,
  base_currency VARCHAR(10) NOT NULL,
  quote_currency VARCHAR(10) NOT NULL,
  rate NUMERIC(14, 6) NOT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'api',
  source_url VARCHAR(500) NULL,
  fetched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_infra_fx_pair UNIQUE (base_currency, quote_currency)
);
CREATE INDEX IF NOT EXISTS ix_infrastructure_fx_rates_base_currency
  ON infrastructure_fx_rates(base_currency);
CREATE INDEX IF NOT EXISTS ix_infrastructure_fx_rates_quote_currency
  ON infrastructure_fx_rates(quote_currency);

CREATE TABLE IF NOT EXISTS provider_integrations (
  id SERIAL PRIMARY KEY,
  provider_code VARCHAR(60) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  adapter_type VARCHAR(40) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  requires_api_key BOOLEAN NOT NULL DEFAULT FALSE,
  env_var_names_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  refresh_interval_hours INTEGER NOT NULL DEFAULT 24,
  rate_limit_per_hour INTEGER NOT NULL DEFAULT 12,
  last_sync_at TIMESTAMP NULL,
  last_sync_status VARCHAR(30) NULL,
  last_sync_message TEXT NULL,
  encrypted_credentials TEXT NULL,
  credentials_configured BOOLEAN NOT NULL DEFAULT FALSE,
  credentials_updated_at TIMESTAMP NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Upgrade guards for databases that created provider_integrations before 9358982
ALTER TABLE provider_integrations
  ADD COLUMN IF NOT EXISTS encrypted_credentials TEXT NULL,
  ADD COLUMN IF NOT EXISTS credentials_configured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS credentials_updated_at TIMESTAMP NULL;

CREATE TABLE IF NOT EXISTS project_infrastructure_profiles (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  billing_arrangement VARCHAR(40) NOT NULL DEFAULT 'client_direct',
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  monthly_infra_budget NUMERIC(14, 2) NULL,
  tax_label VARCHAR(40) NOT NULL DEFAULT 'GST',
  tax_rate_percent NUMERIC(6, 2) NOT NULL DEFAULT 18,
  contingency_percent NUMERIC(6, 2) NOT NULL DEFAULT 10,
  developer_margin_percent NUMERIC(6, 2) NOT NULL DEFAULT 0,
  management_fee_monthly NUMERIC(14, 2) NOT NULL DEFAULT 0,
  support_fee_monthly NUMERIC(14, 2) NOT NULL DEFAULT 0,
  one_time_setup_fee NUMERIC(14, 2) NOT NULL DEFAULT 0,
  warn_threshold_percent INTEGER NOT NULL DEFAULT 70,
  scale_threshold_percent INTEGER NOT NULL DEFAULT 85,
  critical_threshold_percent INTEGER NOT NULL DEFAULT 95,
  budget_alert_percent INTEGER NOT NULL DEFAULT 80,
  expiry_warning_days INTEGER NOT NULL DEFAULT 30,
  domain_expiry_date DATE NULL,
  ssl_expiry_date DATE NULL,
  share_infra_with_client BOOLEAN NOT NULL DEFAULT FALSE,
  is_ecommerce BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Upgrade guards for databases that created project_infrastructure_profiles before 9358982
ALTER TABLE project_infrastructure_profiles
  ADD COLUMN IF NOT EXISTS domain_expiry_date DATE NULL,
  ADD COLUMN IF NOT EXISTS ssl_expiry_date DATE NULL,
  ADD COLUMN IF NOT EXISTS budget_alert_percent INTEGER NOT NULL DEFAULT 80,
  ADD COLUMN IF NOT EXISTS expiry_warning_days INTEGER NOT NULL DEFAULT 30;

CREATE TABLE IF NOT EXISTS project_service_selections (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  service_slug VARCHAR(60) NOT NULL,
  provider_id INTEGER NULL REFERENCES infrastructure_provider_catalog(id) ON DELETE SET NULL,
  pricing_snapshot_id INTEGER NULL REFERENCES infrastructure_pricing_snapshots(id) ON DELETE SET NULL,
  region VARCHAR(80) NOT NULL DEFAULT 'global',
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
  is_optional BOOLEAN NOT NULL DEFAULT FALSE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  custom_price_override NUMERIC(14, 4) NULL,
  custom_currency_override VARCHAR(10) NULL,
  custom_billing_unit VARCHAR(30) NULL,
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_proj_svc_sel_project
  ON project_service_selections(project_id, service_slug);

CREATE TABLE IF NOT EXISTS infrastructure_usage_assumptions (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  registered_users INTEGER NOT NULL DEFAULT 500,
  mau INTEGER NOT NULL DEFAULT 200,
  dau INTEGER NOT NULL DEFAULT 40,
  peak_concurrent_users INTEGER NOT NULL DEFAULT 15,
  requests_per_user INTEGER NOT NULL DEFAULT 40,
  monthly_page_views INTEGER NOT NULL DEFAULT 15000,
  monthly_orders INTEGER NOT NULL DEFAULT 0,
  avg_order_value NUMERIC(14, 2) NOT NULL DEFAULT 0,
  product_image_storage_gb NUMERIC(12, 2) NOT NULL DEFAULT 2,
  monthly_bandwidth_gb NUMERIC(12, 2) NOT NULL DEFAULT 20,
  emails_per_month INTEGER NOT NULL DEFAULT 1000,
  database_storage_gb NUMERIC(12, 2) NOT NULL DEFAULT 1,
  file_upload_volume_gb NUMERIC(12, 2) NOT NULL DEFAULT 1,
  gateway_percent_fee NUMERIC(6, 3) NOT NULL DEFAULT 2,
  gateway_fixed_fee NUMERIC(10, 2) NOT NULL DEFAULT 0,
  gateway_tax_percent NUMERIC(6, 2) NOT NULL DEFAULT 18,
  payment_method_mix_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS infrastructure_cost_estimates (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label VARCHAR(160) NOT NULL DEFAULT 'Current Estimate',
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  fx_rate_used NUMERIC(14, 6) NULL,
  fx_source VARCHAR(200) NULL,
  fx_timestamp TIMESTAMP NULL,
  one_time_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  monthly_recurring_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  annual_recurring_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  monthly_usage_overage_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  annualized_domain_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  contingency_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  internal_monthly_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  internal_annual_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  client_one_time_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  client_monthly_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  client_annual_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  developer_monthly_profit NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_gmv_monthly NUMERIC(16, 2) NOT NULL DEFAULT 0,
  payment_gateway_monthly_fee NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_net_settlement NUMERIC(16, 2) NOT NULL DEFAULT 0,
  cost_per_active_user NUMERIC(14, 4) NOT NULL DEFAULT 0,
  has_unverified_prices BOOLEAN NOT NULL DEFAULT FALSE,
  stale_price_count INTEGER NOT NULL DEFAULT 0,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_infrastructure_cost_estimates_project_id
  ON infrastructure_cost_estimates(project_id);

CREATE TABLE IF NOT EXISTS infrastructure_cost_line_items (
  id SERIAL PRIMARY KEY,
  estimate_id INTEGER NOT NULL REFERENCES infrastructure_cost_estimates(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  service_slug VARCHAR(60) NOT NULL,
  provider_name VARCHAR(120) NOT NULL,
  plan_name VARCHAR(160) NOT NULL,
  category_type VARCHAR(30) NOT NULL DEFAULT 'monthly',
  billing_unit VARCHAR(30) NOT NULL DEFAULT 'month',
  native_currency VARCHAR(10) NOT NULL DEFAULT 'USD',
  native_amount NUMERIC(14, 4) NULL,
  fx_rate NUMERIC(14, 6) NULL,
  converted_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  monthly_equivalent NUMERIC(14, 2) NOT NULL DEFAULT 0,
  annual_equivalent NUMERIC(14, 2) NOT NULL DEFAULT 0,
  formula_explanation TEXT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'manual',
  source_url VARCHAR(500) NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_stale BOOLEAN NOT NULL DEFAULT FALSE,
  last_verified_at TIMESTAMP NULL
);
CREATE INDEX IF NOT EXISTS ix_infrastructure_cost_line_items_estimate_id
  ON infrastructure_cost_line_items(estimate_id);
CREATE INDEX IF NOT EXISTS ix_infrastructure_cost_line_items_project_id
  ON infrastructure_cost_line_items(project_id);

CREATE TABLE IF NOT EXISTS infrastructure_scaling_scenarios (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_tier INTEGER NOT NULL,
  label VARCHAR(80) NOT NULL,
  monthly_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  annual_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  cost_per_user NUMERIC(14, 4) NOT NULL DEFAULT 0,
  recommended_hosting_plan VARCHAR(160) NULL,
  recommended_db_plan VARCHAR(160) NULL,
  cpu_required VARCHAR(60) NULL,
  ram_gb_required NUMERIC(10, 2) NOT NULL DEFAULT 0,
  storage_gb_required NUMERIC(12, 2) NOT NULL DEFAULT 0,
  bandwidth_gb_required NUMERIC(12, 2) NOT NULL DEFAULT 0,
  db_connections_required INTEGER NOT NULL DEFAULT 0,
  monthly_api_requests INTEGER NOT NULL DEFAULT 0,
  estimated_utilization_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
  utilization_level VARCHAR(20) NOT NULL DEFAULT 'ok',
  breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  recommendations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  computed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_infrastructure_scaling_scenarios_project_id
  ON infrastructure_scaling_scenarios(project_id);

CREATE TABLE IF NOT EXISTS infrastructure_deployment_checklists (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category VARCHAR(40) NOT NULL,
  item_key VARCHAR(80) NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NULL,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMP NULL,
  linked_task_id INTEGER NULL REFERENCES tasks(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT uq_infra_checklist_proj_key UNIQUE (project_id, item_key)
);
CREATE INDEX IF NOT EXISTS ix_infrastructure_deployment_checklists_project_id
  ON infrastructure_deployment_checklists(project_id);
CREATE INDEX IF NOT EXISTS ix_infrastructure_deployment_checklists_category
  ON infrastructure_deployment_checklists(category);

CREATE TABLE IF NOT EXISTS infrastructure_cost_history (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  estimate_id INTEGER NULL REFERENCES infrastructure_cost_estimates(id) ON DELETE SET NULL,
  period_label VARCHAR(60) NOT NULL,
  estimated_monthly NUMERIC(14, 2) NOT NULL DEFAULT 0,
  actual_monthly NUMERIC(14, 2) NULL,
  estimated_annual NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_infra_history_proj_recorded
  ON infrastructure_cost_history(project_id, recorded_at);

CREATE TABLE IF NOT EXISTS infrastructure_actual_expenses (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  period_label VARCHAR(60) NOT NULL,
  service_slug VARCHAR(60) NOT NULL,
  provider_name VARCHAR(120) NOT NULL,
  description TEXT NULL,
  billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly',
  native_currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  native_amount NUMERIC(14, 4) NOT NULL,
  fx_rate NUMERIC(14, 6) NOT NULL DEFAULT 1,
  fx_source VARCHAR(200) NULL,
  fx_timestamp TIMESTAMP NULL,
  converted_amount NUMERIC(14, 2) NOT NULL,
  monthly_equivalent NUMERIC(14, 2) NOT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'manual',
  invoice_reference VARCHAR(120) NULL,
  expense_date DATE NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_infra_actual_proj_period
  ON infrastructure_actual_expenses(project_id, period_label);

CREATE TABLE IF NOT EXISTS infrastructure_alerts (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  dedupe_key VARCHAR(120) NOT NULL,
  alert_type VARCHAR(30) NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'warning',
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  metric_value VARCHAR(80) NULL,
  threshold_value VARCHAR(80) NULL,
  recommended_action TEXT NULL,
  is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_infra_alert_proj_key UNIQUE (project_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_infra_alerts_proj_resolved
  ON infrastructure_alerts(project_id, is_resolved);
