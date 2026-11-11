-- Migration 076: Ensure requestor_email column exists on requests table
-- This migration ensures the requestor_email column exists on the requests table
-- Addresses missing requestor_email column error in TV show requests

DO $$
BEGIN
    -- Add requestor_email column to requests table if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'requests'
        AND column_name = 'requestor_email'
    ) THEN
        ALTER TABLE public.requests ADD COLUMN requestor_email VARCHAR(255);
        RAISE NOTICE 'Added requestor_email column to requests table';
    END IF;

    -- Create index for performance if it doesn't exist
    CREATE INDEX IF NOT EXISTS idx_requests_requestor_email
        ON public.requests(requestor_email);

    RAISE NOTICE 'Migration 076 completed: Ensured requestor_email column exists on requests table';

END;
$$;