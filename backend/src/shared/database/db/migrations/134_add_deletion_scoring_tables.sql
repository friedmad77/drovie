-- Migration: Add deletion scoring tables
-- Purpose: Enable storage management deletion candidates feature with scoring algorithm

-- Create media_deletion_scores table for caching calculated scores
CREATE TABLE IF NOT EXISTS media_deletion_scores (
    id SERIAL PRIMARY KEY,
    media_type VARCHAR(10) NOT NULL CHECK (media_type IN ('movie', 'tv')),
    plex_rating_key VARCHAR(50) NOT NULL,
    tmdb_id INTEGER,
    title VARCHAR(500) NOT NULL,
    year INTEGER,
    final_score NUMERIC(3,1) NOT NULL CHECK (final_score >= 0 AND final_score <= 10),
    score_breakdown JSONB NOT NULL,
    is_upgrade_candidate BOOLEAN DEFAULT false,
    last_calculated TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(media_type, plex_rating_key)
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_deletion_scores_media_type ON media_deletion_scores(media_type);
CREATE INDEX IF NOT EXISTS idx_deletion_scores_plex_rating_key ON media_deletion_scores(plex_rating_key);
CREATE INDEX IF NOT EXISTS idx_deletion_scores_tmdb_id ON media_deletion_scores(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_deletion_scores_final_score ON media_deletion_scores(final_score);
CREATE INDEX IF NOT EXISTS idx_deletion_scores_upgrade_candidate ON media_deletion_scores(is_upgrade_candidate);
CREATE INDEX IF NOT EXISTS idx_deletion_scores_last_calculated ON media_deletion_scores(last_calculated);

-- Create deletion_failed_items table for tracking failed Plex API deletions
CREATE TABLE IF NOT EXISTS deletion_failed_items (
    id SERIAL PRIMARY KEY,
    media_type VARCHAR(10) NOT NULL CHECK (media_type IN ('movie', 'tv')),
    plex_rating_key VARCHAR(50) NOT NULL,
    title VARCHAR(500) NOT NULL,
    error_message TEXT,
    failed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    retry_count INTEGER DEFAULT 0,
    last_retry_at TIMESTAMP WITH TIME ZONE,
    resolved_at TIMESTAMP WITH TIME ZONE
);

-- Create indexes for failed deletions
CREATE INDEX IF NOT EXISTS idx_failed_deletions_media_type ON deletion_failed_items(media_type);
CREATE INDEX IF NOT EXISTS idx_failed_deletions_plex_rating_key ON deletion_failed_items(plex_rating_key);
CREATE INDEX IF NOT EXISTS idx_failed_deletions_resolved ON deletion_failed_items(resolved_at) WHERE resolved_at IS NULL;

-- Add comments for documentation
COMMENT ON TABLE media_deletion_scores IS 'Cached deletion scores for media items (0-10 scale, recalculated periodically)';
COMMENT ON COLUMN media_deletion_scores.final_score IS 'Final deletion score (0 = definitely delete, 10 = definitely keep)';
COMMENT ON COLUMN media_deletion_scores.score_breakdown IS 'JSONB with detailed score breakdown by factor (rating, watch, quality, list, request)';
COMMENT ON COLUMN media_deletion_scores.is_upgrade_candidate IS 'True if highly rated but low quality (candidate for upgrade, not deletion)';
COMMENT ON TABLE deletion_failed_items IS 'Tracks media items that failed to delete via Plex API for manual retry';
