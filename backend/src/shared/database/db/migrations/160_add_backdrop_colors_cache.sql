-- Cache for extracted dominant colors from TMDB backdrop images
-- Used as fallback when Plex UltraBlur colors are unavailable (non-Plex movies)
CREATE TABLE IF NOT EXISTS backdrop_colors_cache (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL,
    media_type VARCHAR(10) NOT NULL DEFAULT 'movie',
    backdrop_path VARCHAR(255) NOT NULL,
    top_left VARCHAR(7) NOT NULL,
    top_right VARCHAR(7) NOT NULL,
    bottom_left VARCHAR(7) NOT NULL,
    bottom_right VARCHAR(7) NOT NULL,
    source VARCHAR(20) NOT NULL DEFAULT 'tmdb_backdrop',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Unique constraint: one color set per tmdb_id + media_type
CREATE UNIQUE INDEX IF NOT EXISTS idx_backdrop_colors_cache_tmdb_type
    ON backdrop_colors_cache (tmdb_id, media_type);
