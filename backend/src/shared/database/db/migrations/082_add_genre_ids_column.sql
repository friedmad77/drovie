-- Migration 082: Add missing genre_ids column to requests table
-- Addresses production error: "column r.genre_ids does not exist"

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 082: Adding genre_ids column to requests table...';

    -- Add genre_ids column to requests table if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'genre_ids'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN genre_ids JSON DEFAULT '[]'::json;
        RAISE NOTICE 'Added genre_ids column to requests table with JSON type and default empty array';
    ELSE
        RAISE NOTICE 'genre_ids column already exists in requests table';
    END IF;

    -- Note: No index created for genre_ids as JSON type requires specialized operators

    RAISE NOTICE 'Migration 082 completed: genre_ids column ensured in requests table';

END;
$$;