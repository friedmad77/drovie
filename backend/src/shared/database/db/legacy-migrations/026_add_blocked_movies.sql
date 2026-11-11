-- Migration 026: Add blocked movies table for admin content moderation
-- This allows admins to block specific movies from appearing in TMDB search results

-- Create blocked_movies table
CREATE TABLE IF NOT EXISTS blocked_movies (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL UNIQUE,
    title VARCHAR(500) NOT NULL,
    year INTEGER,
    poster_path VARCHAR(500),
    reason VARCHAR(1000),
    blocked_by VARCHAR(255) NOT NULL,
    blocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Add indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_blocked_movies_tmdb_id ON blocked_movies(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_blocked_movies_blocked_by ON blocked_movies(blocked_by);
CREATE INDEX IF NOT EXISTS idx_blocked_movies_blocked_at ON blocked_movies(blocked_at);

-- Add comments for documentation
COMMENT ON TABLE blocked_movies IS 'Movies that have been blocked by administrators from appearing in search results';
COMMENT ON COLUMN blocked_movies.tmdb_id IS 'The Movie Database ID of the blocked movie';
COMMENT ON COLUMN blocked_movies.title IS 'Title of the blocked movie';
COMMENT ON COLUMN blocked_movies.year IS 'Release year of the blocked movie';
COMMENT ON COLUMN blocked_movies.poster_path IS 'TMDB poster path for the blocked movie';
COMMENT ON COLUMN blocked_movies.reason IS 'Optional reason for blocking the movie';
COMMENT ON COLUMN blocked_movies.blocked_by IS 'Username of the admin who blocked the movie';
COMMENT ON COLUMN blocked_movies.blocked_at IS 'Timestamp when the movie was blocked';