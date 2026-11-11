-- NAS Storage Tracking Migration
-- Adds tables and settings for monitoring NAS storage usage and trends

-- Storage snapshots table for historical tracking
CREATE TABLE IF NOT EXISTS nas_storage_snapshots (
    id SERIAL PRIMARY KEY,
    library_path TEXT NOT NULL,
    library_type VARCHAR(20) NOT NULL CHECK (library_type IN ('movies', 'tv')),
    total_bytes BIGINT NOT NULL,
    used_bytes BIGINT NOT NULL,
    free_bytes BIGINT NOT NULL,
    file_count INTEGER NOT NULL,
    snapshot_date TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for efficient querying
CREATE INDEX IF NOT EXISTS idx_nas_snapshots_date
    ON nas_storage_snapshots(snapshot_date DESC);

CREATE INDEX IF NOT EXISTS idx_nas_snapshots_library
    ON nas_storage_snapshots(library_path, snapshot_date DESC);

CREATE INDEX IF NOT EXISTS idx_nas_snapshots_type
    ON nas_storage_snapshots(library_type);

-- Settings for NAS storage management
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
    ('nas_storage_enabled', 'true', 'Enable NAS storage monitoring', 'nas_config', false),
    ('nas_storage_check_interval_hours', '6', 'Hours between NAS storage snapshots', 'nas_config', false),
    ('nas_storage_retention_days', '90', 'Days to retain storage snapshot history', 'nas_config', false),
    ('nas_movies_path', '/nas/movies', 'Path to NAS movies directory', 'nas_config', false),
    ('nas_tv_path', '/nas/tv', 'Path to NAS TV shows directory', 'nas_config', false)
ON CONFLICT (key) DO NOTHING;
