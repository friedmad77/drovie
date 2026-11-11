-- Migration 077: Ensure plex_movies table exists
-- This migration ensures the plex_movies table is created if missing
-- Addresses missing plex_movies table error in movie watch status

DO $$
BEGIN
    -- Create plex_movies table if it doesn't exist
    CREATE TABLE IF NOT EXISTS public.plex_movies (
        id SERIAL PRIMARY KEY,
        plex_rating_key VARCHAR(50) NOT NULL UNIQUE,
        plex_library_key VARCHAR(50) NOT NULL,
        title VARCHAR(500) NOT NULL,
        year INTEGER,
        tmdb_id INTEGER,
        imdb_id VARCHAR(20),
        duration BIGINT, -- in milliseconds
        added_at TIMESTAMP,
        updated_at TIMESTAMP,
        view_count INTEGER DEFAULT 0,
        last_viewed_at TIMESTAMP,
        -- Plex metadata
        summary TEXT,
        tagline TEXT,
        poster_url TEXT,
        thumb_url TEXT,
        art_url TEXT,
        content_rating VARCHAR(10),
        studio VARCHAR(200),
        -- Plex GUID for better matching (added in migration 060)
        guid TEXT,
        -- Internal tracking
        synced_at TIMESTAMP DEFAULT NOW(),
        is_active BOOLEAN DEFAULT true, -- false if removed from Plex
        created_at TIMESTAMP DEFAULT NOW()
    );

    -- Add guid column if it doesn't exist (for existing tables)
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_movies'
        AND column_name = 'guid'
    ) THEN
        ALTER TABLE public.plex_movies ADD COLUMN guid TEXT;
        RAISE NOTICE 'Added guid column to plex_movies table';
    END IF;

    -- Create indexes if they don't exist
    CREATE INDEX IF NOT EXISTS idx_plex_movies_rating_key ON public.plex_movies(plex_rating_key);
    CREATE INDEX IF NOT EXISTS idx_plex_movies_tmdb_id ON public.plex_movies(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_plex_movies_title_year ON public.plex_movies(title, year);
    CREATE INDEX IF NOT EXISTS idx_plex_movies_library_key ON public.plex_movies(plex_library_key);
    CREATE INDEX IF NOT EXISTS idx_plex_movies_is_active ON public.plex_movies(is_active);
    CREATE INDEX IF NOT EXISTS idx_plex_movies_synced_at ON public.plex_movies(synced_at);

    -- Only create guid index if guid column exists
    IF EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_movies'
        AND column_name = 'guid'
    ) THEN
        CREATE INDEX IF NOT EXISTS idx_plex_movies_guid ON public.plex_movies(guid);
    END IF;

    RAISE NOTICE 'Migration 077 completed: Ensured plex_movies table exists with proper structure';

END;
$$;