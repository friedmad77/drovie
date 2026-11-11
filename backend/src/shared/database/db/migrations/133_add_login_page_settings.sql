-- Migration: Add login page design setting and poster cache table
-- Purpose: Enable configurable login page design (default video or animated posters)

-- Add login_page_design setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
    'login_page_design',
    'default',
    'Login page background design: default (video) or posters (sliding movie posters)',
    'login_security',
    false
)
ON CONFLICT (key) DO NOTHING;

-- Create login poster cache table for 24-hour caching of poster selection
CREATE TABLE IF NOT EXISTS login_poster_cache (
    id SERIAL PRIMARY KEY,
    cache_key VARCHAR(50) NOT NULL UNIQUE DEFAULT 'login_posters',
    poster_data JSONB NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Index for cache lookup and expiration checks
CREATE INDEX IF NOT EXISTS idx_login_poster_cache_key ON login_poster_cache(cache_key);
CREATE INDEX IF NOT EXISTS idx_login_poster_cache_expires ON login_poster_cache(expires_at);

COMMENT ON TABLE login_poster_cache IS 'Server-side cache for login page poster selection (24hr TTL)';
COMMENT ON COLUMN login_poster_cache.poster_data IS 'JSON array of poster objects with tmdb_id, poster_path, title, content_type';
