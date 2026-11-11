-- Migration 071: Ensure plex_tv_shows table exists
-- This migration ensures the plex_tv_shows table is created if missing
-- Addresses baseline schema application issues in fresh installations

DO $$
BEGIN
    -- Create plex_tv_shows table if it doesn't exist
    CREATE TABLE IF NOT EXISTS public.plex_tv_shows (
        id SERIAL PRIMARY KEY,
        plex_rating_key VARCHAR(50) NOT NULL UNIQUE,
        plex_library_key VARCHAR(50) NOT NULL,
        title VARCHAR(500) NOT NULL,
        year INTEGER,
        tmdb_id INTEGER,
        imdb_id VARCHAR(20),
        added_at TIMESTAMP,
        updated_at TIMESTAMP,
        -- Plex metadata
        summary TEXT,
        tagline TEXT,
        poster_url TEXT,
        thumb_url TEXT,
        art_url TEXT,
        content_rating VARCHAR(10),
        studio VARCHAR(200),
        season_count INTEGER DEFAULT 0,
        episode_count INTEGER DEFAULT 0,
        -- Plex GUID for better matching (added in later migration)
        guid VARCHAR(255),
        -- Internal tracking
        synced_at TIMESTAMP DEFAULT NOW(),
        is_active BOOLEAN DEFAULT true, -- false if removed from Plex
        created_at TIMESTAMP DEFAULT NOW()
    );

    -- Add guid column if it doesn't exist (for existing tables)
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_tv_shows'
        AND column_name = 'guid'
    ) THEN
        ALTER TABLE public.plex_tv_shows ADD COLUMN guid VARCHAR(255);
    END IF;

    -- Create indexes for plex_tv_shows if they don't exist
    CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_rating_key ON public.plex_tv_shows(plex_rating_key);
    CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_tmdb_id ON public.plex_tv_shows(tmdb_id);
    CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_title_year ON public.plex_tv_shows(title, year);
    CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_library_key ON public.plex_tv_shows(plex_library_key);
    CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_is_active ON public.plex_tv_shows(is_active);

    -- Only create guid index if guid column exists
    IF EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_tv_shows'
        AND column_name = 'guid'
    ) THEN
        CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_guid ON public.plex_tv_shows(guid);
    END IF;

END;
$$;

DO $$
BEGIN
    -- Create plex_tv_episodes table if it doesn't exist
    CREATE TABLE IF NOT EXISTS public.plex_tv_episodes (
        id SERIAL PRIMARY KEY,
        plex_rating_key VARCHAR(50) NOT NULL UNIQUE,
        show_rating_key VARCHAR(50) NOT NULL, -- References plex_tv_shows.plex_rating_key
        season_number INTEGER NOT NULL,
        episode_number INTEGER NOT NULL,
        title VARCHAR(500),
        duration BIGINT, -- in milliseconds
        added_at TIMESTAMP,
        updated_at TIMESTAMP,
        view_count INTEGER DEFAULT 0,
        last_viewed_at TIMESTAMP,
        -- Plex metadata
        summary TEXT,
        thumb_url TEXT,
        art_url TEXT,
        -- Plex GUID for better matching (added in later migration)
        guid VARCHAR(255),
        -- Internal tracking
        synced_at TIMESTAMP DEFAULT NOW(),
        is_active BOOLEAN DEFAULT true, -- false if removed from Plex
        created_at TIMESTAMP DEFAULT NOW(),
        -- Foreign key constraint
        CONSTRAINT fk_show_rating_key
            FOREIGN KEY (show_rating_key)
            REFERENCES public.plex_tv_shows(plex_rating_key)
            ON DELETE CASCADE
    );

    -- Add guid column if it doesn't exist (for existing tables)
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_tv_episodes'
        AND column_name = 'guid'
    ) THEN
        ALTER TABLE public.plex_tv_episodes ADD COLUMN guid VARCHAR(255);
    END IF;

    -- Create indexes for plex_tv_episodes if they don't exist
    CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_rating_key ON public.plex_tv_episodes(plex_rating_key);
    CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_show_rating_key ON public.plex_tv_episodes(show_rating_key);
    CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_season_episode ON public.plex_tv_episodes(show_rating_key, season_number, episode_number);
    CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_is_active ON public.plex_tv_episodes(is_active);

    -- Only create guid index if guid column exists
    IF EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_tv_episodes'
        AND column_name = 'guid'
    ) THEN
        CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_guid ON public.plex_tv_episodes(guid);
    END IF;

END;
$$;

-- Ensure related Plex settings exist
INSERT INTO public.settings (key, value, description, category, is_sensitive, created_at, updated_at)
VALUES
    ('plex_sync_enabled', 'false', 'Enable automatic Plex library synchronization', 'plex_config', false, NOW(), NOW()),
    ('plex_sync_interval_hours', '6', 'Hours between Plex library sync runs', 'plex_config', false, NOW(), NOW()),
    ('plex_tv_library_sections', '', 'Comma-separated list of Plex TV library section IDs to sync', 'plex_config', false, NOW(), NOW())
ON CONFLICT (key) DO NOTHING;

DO $$
BEGIN
    RAISE NOTICE 'Migration 071 completed: Ensured plex_tv_shows table and related infrastructure exists';
END;
$$;