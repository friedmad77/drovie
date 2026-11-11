-- Migration 073: Ensure Plex Authentication Columns Exist
-- This migration ensures all Plex authentication columns exist in the users table
-- Addresses missing plex_id column issue in production

DO $$
BEGIN
    -- Add plex_id column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'plex_id'
    ) THEN
        ALTER TABLE public.users ADD COLUMN plex_id VARCHAR(255);
        RAISE NOTICE 'Added plex_id column to users table';
    END IF;

    -- Add plex_uuid column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'plex_uuid'
    ) THEN
        ALTER TABLE public.users ADD COLUMN plex_uuid VARCHAR(255);
        RAISE NOTICE 'Added plex_uuid column to users table';
    END IF;

    -- Add title column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'title'
    ) THEN
        ALTER TABLE public.users ADD COLUMN title VARCHAR(255);
        RAISE NOTICE 'Added title column to users table';
    END IF;

    -- Add thumb column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'thumb'
    ) THEN
        ALTER TABLE public.users ADD COLUMN thumb TEXT;
        RAISE NOTICE 'Added thumb column to users table';
    END IF;

    -- Add plex_token column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'plex_token'
    ) THEN
        ALTER TABLE public.users ADD COLUMN plex_token TEXT;
        RAISE NOTICE 'Added plex_token column to users table';
    END IF;

    -- Add is_admin column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'is_admin'
    ) THEN
        ALTER TABLE public.users ADD COLUMN is_admin BOOLEAN DEFAULT FALSE;
        RAISE NOTICE 'Added is_admin column to users table';
    END IF;

    -- Add last_login column if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'users'
        AND column_name = 'last_login'
    ) THEN
        ALTER TABLE public.users ADD COLUMN last_login TIMESTAMP;
        RAISE NOTICE 'Added last_login column to users table';
    END IF;

    -- Create indexes if they don't exist
    CREATE INDEX IF NOT EXISTS idx_users_plex_id ON public.users(plex_id) WHERE plex_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_users_is_admin ON public.users(is_admin);
    CREATE INDEX IF NOT EXISTS idx_users_last_login ON public.users(last_login);

    -- Create unique constraint on plex_id if it doesn't exist
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_unique_plex_id ON public.users(plex_id) WHERE plex_id IS NOT NULL;

    RAISE NOTICE 'Migration 073 completed: Ensured all Plex authentication columns exist in users table';

END;
$$;