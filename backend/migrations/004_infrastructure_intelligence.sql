-- Additive, non-destructive PostgreSQL migration for BuildFlow Infrastructure & Cost Intelligence.
-- Does NOT modify projects.total_budget, project_features, milestones, or payments.

ALTER TABLE provider_integrations
  ADD COLUMN IF NOT EXISTS encrypted_credentials TEXT NULL,
  ADD COLUMN IF NOT EXISTS credentials_configured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS credentials_updated_at TIMESTAMP NULL;

ALTER TABLE project_infrastructure_profiles
  ADD COLUMN IF NOT EXISTS domain_expiry_date DATE NULL,
  ADD COLUMN IF NOT EXISTS ssl_expiry_date DATE NULL,
  ADD COLUMN IF NOT EXISTS budget_alert_percent INTEGER NOT NULL DEFAULT 80,
  ADD COLUMN IF NOT EXISTS expiry_warning_days INTEGER NOT NULL DEFAULT 30;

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

