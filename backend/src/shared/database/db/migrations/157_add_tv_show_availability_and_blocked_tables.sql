-- Migration: Add plex_tv_availability and blocked_tv_shows tables
-- These tables mirror the movie equivalents for TV show management

-- Create plex_tv_availability table for manual TV show availability overrides
CREATE TABLE IF NOT EXISTS public.plex_tv_availability (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL UNIQUE,
    title VARCHAR(500),
    year INTEGER,
    is_available BOOLEAN NOT NULL DEFAULT false,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create blocked_tv_shows table for hiding TV shows from the app
CREATE TABLE IF NOT EXISTS public.blocked_tv_shows (
    id SERIAL PRIMARY KEY,
    tmdb_id INTEGER NOT NULL UNIQUE,
    title VARCHAR(500) NOT NULL,
    reason TEXT,
    blocked_by INTEGER,
    blocked_at TIMESTAMP DEFAULT NOW(),
    FOREIGN KEY (blocked_by) REFERENCES public.users(id) ON DELETE SET NULL
);

-- Add indexes for efficient lookups
CREATE INDEX IF NOT EXISTS idx_plex_tv_availability_tmdb_id ON public.plex_tv_availability(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_plex_tv_availability_is_available ON public.plex_tv_availability(is_available);
CREATE INDEX IF NOT EXISTS idx_plex_tv_availability_updated_at ON public.plex_tv_availability(updated_at);

CREATE INDEX IF NOT EXISTS idx_blocked_tv_shows_tmdb_id ON public.blocked_tv_shows(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_blocked_tv_shows_blocked_at ON public.blocked_tv_shows(blocked_at);
