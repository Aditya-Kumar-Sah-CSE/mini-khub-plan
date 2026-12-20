-- BuildFlow Additive Migration 002: Industry Feature Template Engine & Flexible Pricing
-- Preserves all existing tables, projects, features, payments, and tasks.

CREATE TABLE IF NOT EXISTS feature_templates (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(80) NOT NULL UNIQUE,
    category VARCHAR(120) NOT NULL,
    name VARCHAR(160) NOT NULL,
    description TEXT NULL,
    icon VARCHAR(60) NULL DEFAULT 'layers',
    is_system BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_feature_templates_slug ON feature_templates (slug);

CREATE TABLE IF NOT EXISTS feature_template_groups (
    id SERIAL PRIMARY KEY,
    template_id INTEGER NOT NULL REFERENCES feature_templates(id) ON DELETE CASCADE,
    slug VARCHAR(80) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT NULL,
    is_core BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_template_groups_template_order ON feature_template_groups (template_id, sort_order);

CREATE TABLE IF NOT EXISTS feature_template_items (
    id SERIAL PRIMARY KEY,
    group_id INTEGER NOT NULL REFERENCES feature_template_groups(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    description TEXT NULL,
    default_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    estimated_days NUMERIC(6, 2) NOT NULL DEFAULT 1,
    priority VARCHAR(20) NOT NULL DEFAULT 'medium',
    is_required BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_template_items_group_order ON feature_template_items (group_id, sort_order);

-- Additive columns on projects for negotiation & pricing summary persistence
ALTER TABLE projects ADD COLUMN IF NOT EXISTS template_id INTEGER NULL REFERENCES feature_templates(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS pricing_mode VARCHAR(20) NOT NULL DEFAULT 'standard';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS default_budget NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS negotiated_budget NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS other_charges NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS client_agreed_budget NUMERIC(12, 2) NULL;

-- Backfill default/negotiated budget from existing total_budget safely
UPDATE projects SET default_budget = total_budget WHERE default_budget = 0 AND total_budget > 0;
UPDATE projects SET negotiated_budget = total_budget WHERE negotiated_budget = 0 AND total_budget > 0;

-- Additive columns on project_features for editable pricing & template traceability
ALTER TABLE project_features ADD COLUMN IF NOT EXISTS group_name VARCHAR(120) NULL;
ALTER TABLE project_features ADD COLUMN IF NOT EXISTS default_price NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE project_features ADD COLUMN IF NOT EXISTS custom_price NUMERIC(12, 2) NULL;
ALTER TABLE project_features ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE project_features ADD COLUMN IF NOT EXISTS estimated_days NUMERIC(6, 2) NULL;
ALTER TABLE project_features ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE project_features SET default_price = price WHERE default_price = 0 AND price > 0;

-- Audit trail for pricing negotiations and updates
CREATE TABLE IF NOT EXISTS pricing_change_logs (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    feature_id INTEGER NULL REFERENCES project_features(id) ON DELETE SET NULL,
    change_type VARCHAR(40) NOT NULL DEFAULT 'feature_price',
    field_name VARCHAR(60) NOT NULL,
    old_value VARCHAR(120) NULL,
    new_value VARCHAR(120) NULL,
    reason TEXT NULL,
    actor VARCHAR(120) NOT NULL DEFAULT 'Developer',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pricing_logs_project_created ON pricing_change_logs (project_id, created_at);

