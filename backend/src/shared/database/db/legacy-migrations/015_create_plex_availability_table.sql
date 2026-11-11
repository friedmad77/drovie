-- Create plex_availability table for manual movie availability tracking
CREATE TABLE IF NOT EXISTS plex_availability (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL UNIQUE,
    title VARCHAR(500),
    year INTEGER,
    is_available BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_plex_availability_tmdb_id ON plex_availability(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_plex_availability_is_available ON plex_availability(is_available);