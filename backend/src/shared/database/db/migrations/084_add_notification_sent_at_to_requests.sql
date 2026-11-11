-- Migration 084: Add notification_sent_at column to requests table
-- Addresses production error: "column r.notification_sent_at does not exist" in requests route

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 084: Adding notification_sent_at column to requests table...';

    -- Add notification_sent_at column to requests table if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'notification_sent_at'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN notification_sent_at TIMESTAMP WITH TIME ZONE;
        RAISE NOTICE 'Added notification_sent_at column to requests table';
    ELSE
        RAISE NOTICE 'notification_sent_at column already exists in requests table';
    END IF;

    -- Create index for new timestamp column
    CREATE INDEX IF NOT EXISTS idx_requests_notification_sent_at ON public.requests(notification_sent_at);

    RAISE NOTICE 'Migration 084 completed: notification_sent_at column ensured in requests table';

END;
$$;