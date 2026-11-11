-- Create curated movie lists feature tables
-- This migration adds support for Trakt.tv curated movie lists

-- Create curated_lists table for storing list metadata
CREATE TABLE IF NOT EXISTS curated_lists (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    category VARCHAR(100) NOT NULL,
    trakt_list_id VARCHAR(100),
    trakt_slug VARCHAR(255),
    last_synced TIMESTAMP WITH TIME ZONE,
    is_active BOOLEAN DEFAULT true,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Create unique index on trakt identifiers
CREATE UNIQUE INDEX IF NOT EXISTS curated_lists_trakt_list_id_idx ON curated_lists (trakt_list_id) WHERE trakt_list_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS curated_lists_trakt_slug_idx ON curated_lists (trakt_slug) WHERE trakt_slug IS NOT NULL;

-- Create list_movies junction table for storing movies in lists
CREATE TABLE IF NOT EXISTS list_movies (
    id SERIAL PRIMARY KEY,
    list_id INTEGER NOT NULL REFERENCES curated_lists(id) ON DELETE CASCADE,
    tmdb_id INTEGER NOT NULL,
    trakt_id INTEGER,
    position INTEGER DEFAULT 0,
    added_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(list_id, tmdb_id)
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS list_movies_list_id_idx ON list_movies (list_id);
CREATE INDEX IF NOT EXISTS list_movies_tmdb_id_idx ON list_movies (tmdb_id);
CREATE INDEX IF NOT EXISTS list_movies_position_idx ON list_movies (list_id, position);

-- Insert default curated lists (with null slugs to be configured by admin)
INSERT INTO curated_lists (name, description, category, trakt_slug, is_active, sort_order) VALUES
    ('Academy Award Winners - Best Picture', 'Academy Award winners for Best Picture from all years', 'awards', NULL, false, 1),
    ('Golden Globe Winners - Best Motion Picture', 'Golden Globe winners for Best Motion Picture from all years', 'awards', NULL, false, 2),
    ('Best Movies of the 1980s', 'Top rated movies from the 1980s', 'decades', NULL, false, 10),
    ('Best Movies of the 1990s', 'Top rated movies from the 1990s', 'decades', NULL, false, 11),
    ('Best Movies of the 2000s', 'Top rated movies from the 2000s', 'decades', NULL, false, 12),
    ('Best Movies of the 2010s', 'Top rated movies from the 2010s', 'decades', NULL, false, 13),
    ('Cannes Film Festival Winners', 'Palme d''Or winners from Cannes Film Festival', 'festivals', NULL, false, 20),
    ('IMDb Top 250', 'IMDb''s top 250 highest rated movies', 'collections', NULL, false, 30)
ON CONFLICT DO NOTHING;

-- Add settings for curated lists feature
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('curated_lists_enabled', 'true', 'Enable curated movie lists feature', 'features', false),
    ('curated_lists_sync_interval_hours', '24', 'Hours between automatic list sync from Trakt.tv', 'features', false),
    ('curated_lists_per_page', '20', 'Number of movies to show per page in list views', 'features', false)
ON CONFLICT (key) DO NOTHING;