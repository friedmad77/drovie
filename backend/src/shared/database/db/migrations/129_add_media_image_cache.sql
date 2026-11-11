-- Migration: Add media image cache table for Fanart.tv and other external image sources
-- This caches clearLogo and background images for both movies and TV shows

CREATE TABLE IF NOT EXISTS media_image_cache (
  id SERIAL PRIMARY KEY,
  tmdb_id INTEGER NOT NULL,
  media_type VARCHAR(10) NOT NULL CHECK (media_type IN ('movie', 'tv')),
  tvdb_id INTEGER,  -- For TV shows, cached from TMDB external_ids endpoint
  clearlogo_url TEXT,
  background_url TEXT,
  source VARCHAR(50) DEFAULT 'fanart',  -- 'fanart', 'tmdb', etc.
  fetched_at TIMESTAMP DEFAULT NOW(),
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(tmdb_id, media_type)
);

-- Index for fast lookups
CREATE INDEX IF NOT EXISTS idx_media_image_cache_tmdb_type ON media_image_cache(tmdb_id, media_type);
CREATE INDEX IF NOT EXISTS idx_media_image_cache_tvdb_id ON media_image_cache(tvdb_id) WHERE tvdb_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_media_image_cache_fetched_at ON media_image_cache(fetched_at);

-- Add comment for documentation
COMMENT ON TABLE media_image_cache IS 'Cache for external image sources (Fanart.tv) for movies and TV shows not in Plex or missing images';
