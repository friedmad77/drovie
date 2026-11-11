-- Migration 127: Add clearlogo_url and background_square_url columns to plex_movies and plex_tv_shows
-- This migration adds support for Plex clearlogo and backgroundSquare image assets

DO $$
BEGIN
    -- Add columns to plex_movies if they don't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_movies'
        AND column_name = 'clearlogo_url'
    ) THEN
        ALTER TABLE public.plex_movies ADD COLUMN clearlogo_url TEXT;
        RAISE NOTICE 'Added clearlogo_url column to plex_movies table';
    END IF;

    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_movies'
        AND column_name = 'background_square_url'
    ) THEN
        ALTER TABLE public.plex_movies ADD COLUMN background_square_url TEXT;
        RAISE NOTICE 'Added background_square_url column to plex_movies table';
    END IF;

    -- Add columns to plex_tv_shows if they don't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_tv_shows'
        AND column_name = 'clearlogo_url'
    ) THEN
        ALTER TABLE public.plex_tv_shows ADD COLUMN clearlogo_url TEXT;
        RAISE NOTICE 'Added clearlogo_url column to plex_tv_shows table';
    END IF;

    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'plex_tv_shows'
        AND column_name = 'background_square_url'
    ) THEN
        ALTER TABLE public.plex_tv_shows ADD COLUMN background_square_url TEXT;
        RAISE NOTICE 'Added background_square_url column to plex_tv_shows table';
    END IF;

    RAISE NOTICE 'Migration 127 completed: Added clearlogo_url and background_square_url columns';
END;
$$;

