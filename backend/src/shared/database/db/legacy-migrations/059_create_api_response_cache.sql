-- Create API response cache table for cross-session caching
-- This table will store API responses like trending movies, in theaters, streaming, etc.
-- that are not user-specific and can be shared across all users

CREATE TABLE IF NOT EXISTS api_response_cache (
    id SERIAL PRIMARY KEY,
    
    -- Cache identification
    cache_key VARCHAR(255) NOT NULL UNIQUE,
    cache_type VARCHAR(50) NOT NULL, -- 'trending', 'in_theaters', 'streaming', 'related_movies', 'actor_movies', 'videos', 'rotten_tomatoes', 'tmdb_movie_details', 'recently_added_plex'
    
    -- Cache data
    response_data JSONB NOT NULL,
    
    -- Timestamps and expiration
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    
    -- Optional metadata
    metadata JSONB DEFAULT '{}', -- For storing additional info like movieId for related_movies, actorId for actor_movies
    
    -- For manual cache invalidation tracking
    version INTEGER DEFAULT 1
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_api_response_cache_key ON api_response_cache(cache_key);
CREATE INDEX IF NOT EXISTS idx_api_response_cache_type ON api_response_cache(cache_type);
CREATE INDEX IF NOT EXISTS idx_api_response_cache_expires_at ON api_response_cache(expires_at);
CREATE INDEX IF NOT EXISTS idx_api_response_cache_type_expires ON api_response_cache(cache_type, expires_at);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_api_response_cache_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to automatically update updated_at
CREATE TRIGGER update_api_response_cache_updated_at
    BEFORE UPDATE ON api_response_cache
    FOR EACH ROW
    EXECUTE FUNCTION update_api_response_cache_updated_at();

-- Function to clean up expired cache entries
CREATE OR REPLACE FUNCTION cleanup_expired_api_cache()
RETURNS INTEGER AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM api_response_cache WHERE expires_at < CURRENT_TIMESTAMP;
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;