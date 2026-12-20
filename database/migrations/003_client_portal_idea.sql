-- BuildFlow Additive Migration 003: Client Portal Project Idea, Notes, Reference Links & Screenshot References
-- Preserves all existing tables and data. Zero image binaries stored in the database.

CREATE TABLE IF NOT EXISTS project_ideas (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
    overall_idea TEXT NOT NULL DEFAULT '',
    updated_by VARCHAR(120) NOT NULL DEFAULT 'Client',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_project_ideas_project_id ON project_ideas (project_id);

CREATE TABLE IF NOT EXISTS project_idea_notes (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_idea_notes_project_created ON project_idea_notes (project_id, created_at);

CREATE TABLE IF NOT EXISTS project_idea_links (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    url VARCHAR(500) NOT NULL,
    description TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_idea_links_project_id ON project_idea_links (project_id);

CREATE TABLE IF NOT EXISTS project_idea_images (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL DEFAULT 'Design Reference',
    description TEXT NULL,
    storage_provider VARCHAR(30) NOT NULL DEFAULT 'local',
    storage_key VARCHAR(500) NOT NULL,
    image_url VARCHAR(1000) NOT NULL,
    mime_type VARCHAR(40) NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_idea_images_project_order ON project_idea_images (project_id, sort_order);

