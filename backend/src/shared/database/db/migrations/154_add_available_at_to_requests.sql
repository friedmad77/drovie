-- Migration 154: Add available_at column to requests table
-- Tracks when content became available on Plex for display in request history

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 154: Adding available_at column to requests table...';

    -- Add available_at column to requests table if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'available_at'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN available_at TIMESTAMP WITH TIME ZONE;
        RAISE NOTICE 'Added available_at column to requests table';
    ELSE
        RAISE NOTICE 'available_at column already exists in requests table';
    END IF;

    -- Create index for new timestamp column
    CREATE INDEX IF NOT EXISTS idx_requests_available_at ON public.requests(available_at);

    -- Set available_at for existing requests with status = 'available'
    -- Use requested_at as a fallback (not perfect, but better than NULL)
    UPDATE public.requests
    SET available_at = requested_at
    WHERE status = 'available' AND available_at IS NULL;

    RAISE NOTICE 'Migration 154 completed: available_at column ensured in requests table';

END;
$$;
