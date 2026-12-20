-- BuildFlow Additive Schema Migration (PostgreSQL)
-- Preserves all existing tables and data in public.tasks.
-- Do not run against production without explicit approval.

CREATE TABLE IF NOT EXISTS clients (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    company VARCHAR(150) NULL,
    email VARCHAR(255) NULL,
    phone VARCHAR(40) NULL,
    notes TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_clients_name ON clients (name);
CREATE INDEX IF NOT EXISTS idx_clients_email ON clients (email);

CREATE TABLE IF NOT EXISTS projects (
    id SERIAL PRIMARY KEY,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
    name VARCHAR(160) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'Web Application',
    description TEXT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'active',
    tech_stack JSONB NOT NULL DEFAULT '{}'::jsonb,
    currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    payment_type VARCHAR(30) NOT NULL DEFAULT 'milestone',
    total_budget NUMERIC(12, 2) NOT NULL DEFAULT 0,
    start_date DATE NULL,
    expected_delivery_date DATE NULL,
    allow_client_requests BOOLEAN NOT NULL DEFAULT TRUE,
    allow_client_task_visibility BOOLEAN NOT NULL DEFAULT TRUE,
    enable_payment_tracking BOOLEAN NOT NULL DEFAULT TRUE,
    enable_progress_sharing BOOLEAN NOT NULL DEFAULT TRUE,
    include_itemized_in_client_view BOOLEAN NOT NULL DEFAULT TRUE,
    archived_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_projects_client_id ON projects (client_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects (status);
CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects (created_at);

CREATE TABLE IF NOT EXISTS feature_categories (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(60) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS project_features (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    category_id INTEGER NULL REFERENCES feature_categories(id) ON DELETE SET NULL,
    title VARCHAR(160) NOT NULL,
    description TEXT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'not_started',
    priority VARCHAR(20) NOT NULL DEFAULT 'medium',
    price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    is_required BOOLEAN NOT NULL DEFAULT FALSE,
    is_client_requested BOOLEAN NOT NULL DEFAULT FALSE,
    assignee_name VARCHAR(120) NULL,
    target_date DATE NULL,
    completed_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_project_features_project_id ON project_features (project_id);
CREATE INDEX IF NOT EXISTS idx_project_features_category_id ON project_features (category_id);
CREATE INDEX IF NOT EXISTS idx_project_features_project_status ON project_features (project_id, status);

-- Additive columns on existing tasks table (non-destructive)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS project_id INTEGER NULL REFERENCES projects(id) ON DELETE CASCADE;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS feature_id INTEGER NULL REFERENCES project_features(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assignee_name VARCHAR(120) NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS is_client_visible BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks (project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_feature_id ON tasks (feature_id);

CREATE TABLE IF NOT EXISTS milestones (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    phase_name VARCHAR(100) NULL,
    description TEXT NULL,
    amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    percentage NUMERIC(5, 2) NULL,
    progress_percent INTEGER NOT NULL DEFAULT 0,
    start_date DATE NULL,
    due_date DATE NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'planned',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_milestones_project_order ON milestones (project_id, sort_order);

CREATE TABLE IF NOT EXISTS payments (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    milestone_id INTEGER NULL REFERENCES milestones(id) ON DELETE SET NULL,
    title VARCHAR(160) NOT NULL,
    payment_kind VARCHAR(30) NOT NULL DEFAULT 'milestone',
    amount_due NUMERIC(12, 2) NOT NULL,
    amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0,
    due_date DATE NULL,
    paid_at TIMESTAMP NULL,
    method VARCHAR(40) NULL,
    provider VARCHAR(40) NOT NULL DEFAULT 'manual',
    transaction_ref VARCHAR(120) NULL,
    provider_order_id VARCHAR(120) NULL,
    provider_payment_id VARCHAR(120) NULL,
    provider_signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    notes TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_payments_project_status ON payments (project_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_milestone_id ON payments (milestone_id);

CREATE TABLE IF NOT EXISTS invoices (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    payment_id INTEGER NULL REFERENCES payments(id) ON DELETE SET NULL,
    invoice_number VARCHAR(60) NOT NULL UNIQUE,
    amount NUMERIC(12, 2) NOT NULL,
    currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    status VARCHAR(30) NOT NULL DEFAULT 'issued',
    issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    due_date DATE NULL,
    paid_at TIMESTAMP NULL,
    line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_invoices_project_id ON invoices (project_id);
CREATE INDEX IF NOT EXISTS idx_invoices_payment_id ON invoices (payment_id);

CREATE TABLE IF NOT EXISTS client_requests (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    description TEXT NULL,
    priority VARCHAR(20) NOT NULL DEFAULT 'medium',
    estimated_cost NUMERIC(12, 2) NULL,
    suggested_deadline DATE NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'requested',
    converted_feature_id INTEGER NULL REFERENCES project_features(id) ON DELETE SET NULL,
    developer_notes TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_client_requests_project_id ON client_requests (project_id);
CREATE INDEX IF NOT EXISTS idx_client_requests_status ON client_requests (status);

CREATE TABLE IF NOT EXISTS client_feedback (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    author_name VARCHAR(120) NULL,
    rating INTEGER NULL,
    category VARCHAR(40) NOT NULL DEFAULT 'general',
    message TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_client_feedback_project_id ON client_feedback (project_id);

CREATE TABLE IF NOT EXISTS project_share_tokens (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    token_prefix VARCHAR(16) NOT NULL,
    label VARCHAR(100) NOT NULL DEFAULT 'Primary Client Link',
    expires_at TIMESTAMP NULL,
    revoked_at TIMESTAMP NULL,
    last_accessed_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_share_tokens_project_revoked ON project_share_tokens (project_id, revoked_at);

CREATE TABLE IF NOT EXISTS activity_logs (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NULL REFERENCES projects(id) ON DELETE CASCADE,
    event_type VARCHAR(40) NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NULL,
    actor VARCHAR(120) NOT NULL DEFAULT 'Developer',
    entity_type VARCHAR(60) NULL,
    entity_id INTEGER NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_activity_project_created ON activity_logs (project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_event_type ON activity_logs (event_type);

CREATE TABLE IF NOT EXISTS developer_settings (
    id SERIAL PRIMARY KEY,
    developer_name VARCHAR(120) NOT NULL DEFAULT 'Arjun Kapoor',
    developer_role VARCHAR(120) NOT NULL DEFAULT 'Full-Stack Dev',
    studio_name VARCHAR(150) NOT NULL DEFAULT 'BuildFlow Studio',
    default_currency VARCHAR(10) NOT NULL DEFAULT 'INR',
    upi_id VARCHAR(120) NULL DEFAULT 'buildflow@upi',
    razorpay_mode VARCHAR(20) NOT NULL DEFAULT 'disabled',
    razorpay_key_id VARCHAR(120) NULL,
    default_token_expiry_days INTEGER NOT NULL DEFAULT 30,
    include_itemized_default BOOLEAN NOT NULL DEFAULT TRUE,
    allow_client_requests_default BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Seed default feature categories
INSERT INTO feature_categories (slug, name, sort_order) VALUES
    ('basic', 'Basic Features', 1),
    ('additional', 'Additional Features', 2),
    ('client_requested', 'Client Requested', 3),
    ('custom', 'Custom Features', 4)
ON CONFLICT (slug) DO NOTHING;

-- Seed default developer settings row
INSERT INTO developer_settings (id, developer_name, developer_role, studio_name, default_currency, upi_id, razorpay_mode)
VALUES (1, 'Arjun Kapoor', 'Full-Stack Dev', 'BuildFlow Studio', 'INR', 'buildflow@upi', 'disabled')
ON CONFLICT (id) DO NOTHING;

