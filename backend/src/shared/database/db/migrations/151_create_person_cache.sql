-- Migration 151: Create person cache table for TMDB person data
-- Caches actor, director, and other film personnel data with 7-day TTL
-- Pattern follows tmdb_cache for consistency

CREATE TABLE IF NOT EXISTS person_cache (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL UNIQUE,

    -- Core data for quick access (avoids parsing JSONB for common fields)
    name VARCHAR(500) NOT NULL,
    known_for_department VARCHAR(100),
    profile_path VARCHAR(200),
    biography TEXT,
    birthday DATE,
    deathday DATE,
    place_of_birth VARCHAR(500),
    gender INTEGER,
    popularity DECIMAL(10, 3),
    also_known_as JSONB DEFAULT '[]'::jsonb,
    imdb_id VARCHAR(20),

    -- Full TMDB response for complete data access
    tmdb_response JSONB NOT NULL,

    -- Credits data (separate JSONB for efficient partial updates)
    movie_credits JSONB,
    tv_credits JSONB,
    combined_credits JSONB,

    -- Images data
    images JSONB,

    -- Cache metadata
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP NOT NULL
);

-- Unique constraint on tmdb_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_person_cache_tmdb_id
    ON person_cache(tmdb_id);

-- Index for expiration cleanup
CREATE INDEX IF NOT EXISTS idx_person_cache_expires_at
    ON person_cache(expires_at);

-- Index for popularity-based queries (e.g., trending people)
CREATE INDEX IF NOT EXISTS idx_person_cache_popularity
    ON person_cache(popularity DESC);

-- Auto-update timestamp trigger (follows existing pattern)
CREATE OR REPLACE FUNCTION update_person_cache_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_person_cache_updated_at ON person_cache;
CREATE TRIGGER update_person_cache_updated_at
    BEFORE UPDATE ON person_cache
    FOR EACH ROW
    EXECUTE FUNCTION update_person_cache_updated_at();
