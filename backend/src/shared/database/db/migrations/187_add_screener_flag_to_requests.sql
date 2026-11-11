-- Migration 187: Add is_screener flag to requests table
-- Flags a request whose acquired copy is a lower-quality screener so the UI can
-- set expectations with users. Admins can toggle it manually; downloads whose
-- torrent title indicates a screener set it automatically.

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 187: Adding is_screener column to requests table...';

    -- Add is_screener column to requests table if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'is_screener'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN is_screener BOOLEAN NOT NULL DEFAULT false;
        RAISE NOTICE 'Added is_screener column to requests table';
    ELSE
        RAISE NOTICE 'is_screener column already exists in requests table';
    END IF;

    -- Index supports the planned follow-up that re-searches screener requests for
    -- higher-quality torrents (filtering WHERE is_screener = true).
    CREATE INDEX IF NOT EXISTS idx_requests_is_screener ON public.requests(is_screener);

    RAISE NOTICE 'Migration 187 completed: is_screener column ensured in requests table';

END;
$$;
