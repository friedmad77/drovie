-- Migration: Create Plex library content tables for comprehensive sync service
-- This replaces the need to search through 1000+ movies for each watch status check

-- Create plex_movies table to store all movies from Plex libraries
CREATE TABLE IF NOT EXISTS plex_movies (
    id SERIAL PRIMARY KEY,
    plex_rating_key VARCHAR(50) NOT NULL UNIQUE,
    plex_library_key VARCHAR(50) NOT NULL,
    title VARCHAR(500) NOT NULL,
    year INTEGER,
    tmdb_id INTEGER,
    imdb_id VARCHAR(20),
    duration BIGINT, -- in milliseconds
    added_at TIMESTAMP,
    updated_at TIMESTAMP,
    view_count INTEGER DEFAULT 0,
    last_viewed_at TIMESTAMP,
    -- Plex metadata
    summary TEXT,
    tagline TEXT,
    poster_url TEXT,
    thumb_url TEXT,
    art_url TEXT,
    content_rating VARCHAR(10),
    studio VARCHAR(200),
    -- Internal tracking
    synced_at TIMESTAMP DEFAULT NOW(),
    is_active BOOLEAN DEFAULT true, -- false if removed from Plex
    -- Index for fast lookups
    created_at TIMESTAMP DEFAULT NOW()
);

-- Create plex_tv_shows table for TV show series
CREATE TABLE IF NOT EXISTS plex_tv_shows (
    id SERIAL PRIMARY KEY,
    plex_rating_key VARCHAR(50) NOT NULL UNIQUE,
    plex_library_key VARCHAR(50) NOT NULL,
    title VARCHAR(500) NOT NULL,
    year INTEGER,
    tmdb_id INTEGER,
    imdb_id VARCHAR(20),
    added_at TIMESTAMP,
    updated_at TIMESTAMP,
    -- Plex metadata
    summary TEXT,
    poster_url TEXT,
    thumb_url TEXT,
    art_url TEXT,
    content_rating VARCHAR(10),
    studio VARCHAR(200),
    -- Season/episode counts
    season_count INTEGER DEFAULT 0,
    episode_count INTEGER DEFAULT 0,
    -- Internal tracking
    synced_at TIMESTAMP DEFAULT NOW(),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Create plex_tv_episodes table for individual episodes
CREATE TABLE IF NOT EXISTS plex_tv_episodes (
    id SERIAL PRIMARY KEY,
    plex_rating_key VARCHAR(50) NOT NULL UNIQUE,
    show_rating_key VARCHAR(50) NOT NULL, -- References plex_tv_shows.plex_rating_key
    season_number INTEGER NOT NULL,
    episode_number INTEGER NOT NULL,
    title VARCHAR(500),
    duration BIGINT, -- in milliseconds
    added_at TIMESTAMP,
    updated_at TIMESTAMP,
    view_count INTEGER DEFAULT 0,
    last_viewed_at TIMESTAMP,
    -- Plex metadata
    summary TEXT,
    thumb_url TEXT,
    -- Internal tracking
    synced_at TIMESTAMP DEFAULT NOW(),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT NOW(),
    -- Foreign key constraint
    CONSTRAINT fk_show_rating_key 
        FOREIGN KEY (show_rating_key) 
        REFERENCES plex_tv_shows(plex_rating_key) 
        ON DELETE CASCADE
);

-- Create indexes for optimal performance
CREATE INDEX IF NOT EXISTS idx_plex_movies_rating_key ON plex_movies(plex_rating_key);
CREATE INDEX IF NOT EXISTS idx_plex_movies_tmdb_id ON plex_movies(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_plex_movies_title_year ON plex_movies(title, year);
CREATE INDEX IF NOT EXISTS idx_plex_movies_library_key ON plex_movies(plex_library_key);
CREATE INDEX IF NOT EXISTS idx_plex_movies_is_active ON plex_movies(is_active);
CREATE INDEX IF NOT EXISTS idx_plex_movies_synced_at ON plex_movies(synced_at);

CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_rating_key ON plex_tv_shows(plex_rating_key);
CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_tmdb_id ON plex_tv_shows(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_title_year ON plex_tv_shows(title, year);
CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_library_key ON plex_tv_shows(plex_library_key);
CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_is_active ON plex_tv_shows(is_active);

CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_rating_key ON plex_tv_episodes(plex_rating_key);
CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_show_rating_key ON plex_tv_episodes(show_rating_key);
CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_season_episode ON plex_tv_episodes(show_rating_key, season_number, episode_number);
CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_is_active ON plex_tv_episodes(is_active);

-- Add settings for the Plex sync service
INSERT INTO public.settings (key, value, description, category, created_at, updated_at) 
VALUES 
    ('plex_sync_enabled', 'false', 'Enable automatic Plex library synchronization', 'plex', NOW(), NOW()),
    ('plex_sync_interval_minutes', '60', 'Interval in minutes for Plex library sync (minimum 15 minutes)', 'plex', NOW(), NOW()),
    ('plex_sync_full_scan_hours', '24', 'Interval in hours for full library scan (minimum 12 hours)', 'plex', NOW(), NOW()),
    ('plex_sync_last_run', '', 'Timestamp of last successful Plex sync', 'plex', NOW(), NOW()),
    ('plex_sync_incremental_enabled', 'true', 'Enable incremental sync for better performance', 'plex', NOW(), NOW())
ON CONFLICT (key) DO NOTHING;

-- Create a view for easy movie request lookup with Plex data
CREATE OR REPLACE VIEW movie_requests_with_plex AS
SELECT 
    r.id as request_id,
    r.tmdb_id,
    r.title as request_title,
    r.year as request_year,
    r.status,
    r.plex_available,
    r.plex_movie_key,
    pm.plex_rating_key,
    pm.title as plex_title,
    pm.year as plex_year,
    pm.duration,
    pm.added_at as plex_added_at,
    pm.view_count as plex_view_count,
    pm.last_viewed_at as plex_last_viewed_at,
    pm.synced_at as plex_synced_at
FROM requests r
LEFT JOIN plex_movies pm ON (
    r.plex_movie_key = pm.plex_rating_key 
    OR (r.tmdb_id = pm.tmdb_id AND r.tmdb_id IS NOT NULL)
    OR (LOWER(r.title) = LOWER(pm.title) AND r.year = pm.year)
)
WHERE pm.is_active = true OR pm.is_active IS NULL;

-- Create a view for TV show requests with Plex data
CREATE OR REPLACE VIEW tv_requests_with_plex AS
SELECT 
    tr.id as request_id,
    tr.tmdb_id,
    tr.show_title as request_title,
    tr.first_air_date,
    tr.status,
    tr.is_available_on_plex,
    pts.plex_rating_key,
    pts.title as plex_title,
    pts.year as plex_year,
    pts.season_count,
    pts.episode_count,
    pts.synced_at as plex_synced_at
FROM tv_show_requests tr
LEFT JOIN plex_tv_shows pts ON (
    tr.tmdb_id = pts.tmdb_id AND tr.tmdb_id IS NOT NULL
    OR (LOWER(tr.show_title) = LOWER(pts.title) AND EXTRACT(YEAR FROM tr.first_air_date) = pts.year)
)
WHERE pts.is_active = true OR pts.is_active IS NULL;