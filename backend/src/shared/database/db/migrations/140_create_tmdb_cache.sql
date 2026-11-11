-- Migration 140: Create unified TMDB cache table for movies and TV shows
-- Supports batch operations for list items endpoint performance optimization
-- Pattern follows tvShowCacheService for consistency

CREATE TABLE IF NOT EXISTS tmdb_cache (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL,
    media_type VARCHAR(10) NOT NULL CHECK (media_type IN ('movie', 'tv')),

    -- Core data for quick access (avoids parsing JSONB for common fields)
    title VARCHAR(500) NOT NULL,
    original_title VARCHAR(500),
    overview TEXT,
    poster_path VARCHAR(200),
    backdrop_path VARCHAR(200),
    release_date DATE,  -- release_date for movies, first_air_date for TV
    vote_average DECIMAL(4, 2),
    vote_count INTEGER,
    popularity DECIMAL(10, 3),
    genre_ids JSONB DEFAULT '[]'::jsonb,

    -- Full TMDB response for complete data access
    tmdb_response JSONB NOT NULL,

    -- Cache metadata
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP NOT NULL
);

-- Unique constraint on tmdb_id + media_type combination
CREATE UNIQUE INDEX IF NOT EXISTS idx_tmdb_cache_unique
    ON tmdb_cache(tmdb_id, media_type);

-- Index for batch lookups by multiple TMDB IDs
CREATE INDEX IF NOT EXISTS idx_tmdb_cache_tmdb_id
    ON tmdb_cache(tmdb_id);

-- Index for expiration cleanup
CREATE INDEX IF NOT EXISTS idx_tmdb_cache_expires_at
    ON tmdb_cache(expires_at);

-- Index for media type filtering
CREATE INDEX IF NOT EXISTS idx_tmdb_cache_media_type
    ON tmdb_cache(media_type);

-- Composite index for efficient batch queries with expiration check
CREATE INDEX IF NOT EXISTS idx_tmdb_cache_batch_lookup
    ON tmdb_cache(tmdb_id, media_type, expires_at);

-- Auto-update timestamp trigger (follows existing pattern from tv_show_cache)
CREATE OR REPLACE FUNCTION update_tmdb_cache_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_tmdb_cache_updated_at ON tmdb_cache;
CREATE TRIGGER update_tmdb_cache_updated_at
    BEFORE UPDATE ON tmdb_cache
    FOR EACH ROW
    EXECUTE FUNCTION update_tmdb_cache_updated_at();
