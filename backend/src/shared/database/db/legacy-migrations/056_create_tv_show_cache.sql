-- Create comprehensive TV show enrichment cache table
CREATE TABLE IF NOT EXISTS tv_show_cache (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL UNIQUE,
    
    -- Basic TV show info
    name VARCHAR(500) NOT NULL,
    first_air_date DATE,
    
    -- Enrichment data
    imdb_id VARCHAR(20),
    content_rating VARCHAR(10),
    backdrop_path VARCHAR(200),
    
    -- Plex availability
    is_available_on_plex BOOLEAN NOT NULL DEFAULT FALSE,
    is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
    
    -- Detailed season/episode availability (JSONB for flexible structure)
    plex_availability_data JSONB,
    
    -- Full enriched TV show data (for complete caching)
    enriched_data JSONB NOT NULL,
    
    -- Cache metadata
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP NOT NULL
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_tv_show_cache_tmdb_id ON tv_show_cache(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_tv_show_cache_expires_at ON tv_show_cache(expires_at);
CREATE INDEX IF NOT EXISTS idx_tv_show_cache_is_available ON tv_show_cache(is_available_on_plex);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_tv_show_cache_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Trigger to automatically update updated_at
DROP TRIGGER IF EXISTS update_tv_show_cache_updated_at ON tv_show_cache;
CREATE TRIGGER update_tv_show_cache_updated_at
    BEFORE UPDATE ON tv_show_cache
    FOR EACH ROW
    EXECUTE FUNCTION update_tv_show_cache_updated_at();