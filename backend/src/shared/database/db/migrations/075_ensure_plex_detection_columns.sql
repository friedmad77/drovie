-- Migration 075: Ensure Plex detection columns exist on requests table
-- This migration ensures plex_movie_key and related Plex columns exist
-- Addresses missing plex_movie_key column error in production

DO $$
BEGIN
    -- Add plex_movie_key column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'plex_movie_key'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN plex_movie_key TEXT;
        RAISE NOTICE 'Added plex_movie_key column to requests table';
    END IF;

    -- Add plex_detected_at column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'plex_detected_at'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN plex_detected_at TIMESTAMP;
        RAISE NOTICE 'Added plex_detected_at column to requests table';
    END IF;

    -- Add plex_available column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'plex_available'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN plex_available BOOLEAN;
        RAISE NOTICE 'Added plex_available column to requests table';
    END IF;

    -- Add plex_library_key column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'plex_library_key'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN plex_library_key VARCHAR(255);
        RAISE NOTICE 'Added plex_library_key column to requests table';
    END IF;

    -- Add plex_last_checked column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'plex_last_checked'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN plex_last_checked TIMESTAMP WITH TIME ZONE;
        RAISE NOTICE 'Added plex_last_checked column to requests table';
    END IF;

    -- Create indexes if they don't exist
    CREATE INDEX IF NOT EXISTS idx_requests_plex_movie_key
        ON public.requests(plex_movie_key)
        WHERE plex_movie_key IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_requests_plex_available
        ON public.requests(plex_available)
        WHERE plex_available IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_requests_plex_library_key
        ON public.requests(plex_library_key)
        WHERE plex_library_key IS NOT NULL;

    RAISE NOTICE 'Migration 075 completed: Ensured all Plex detection columns exist on requests table';

END;
$$;