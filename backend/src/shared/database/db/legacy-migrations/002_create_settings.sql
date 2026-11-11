-- Migration: create_settings
-- Created: 2024-01-02T00:00:00.000Z

-- UP migration
-- Create settings table for storing server configuration
CREATE TABLE IF NOT EXISTS public.settings (
    id SERIAL PRIMARY KEY,
    key VARCHAR(255) UNIQUE NOT NULL,
    value TEXT,
    description TEXT,
    category VARCHAR(100) DEFAULT 'general',
    is_sensitive BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert default settings
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('enable_request_statistics', 'true', 'Show request statistics section on homepage', 'ui_features', false),
    ('tmdb_api_key', '', 'The Movie Database API key', 'api_keys', true),
    ('omdb_api_key', '', 'Open Movie Database API key for Rotten Tomatoes ratings', 'api_keys', true),
    ('plex_server_url', 'http://localhost:32400', 'Plex Media Server URL', 'plex_config', false),
    ('plex_token', '', 'Plex authentication token', 'plex_config', true)
ON CONFLICT (key) DO NOTHING;

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_settings_key ON public.settings(key);
CREATE INDEX IF NOT EXISTS idx_settings_category ON public.settings(category);

-- DOWN migration (rollback)
DROP INDEX IF EXISTS idx_settings_category;
DROP INDEX IF EXISTS idx_settings_key;
DROP TABLE IF EXISTS public.settings;