-- Migration 112: Add missing email_queue columns
-- Adds to_name, body_text, body_html, and request_id columns to email_queue table

DO $$
BEGIN
    RAISE NOTICE 'Adding missing columns to email_queue table...';

    -- Add to_name column if it doesn't exist
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'email_queue' AND column_name = 'to_name'
    ) THEN
        ALTER TABLE email_queue ADD COLUMN to_name VARCHAR(255);
        RAISE NOTICE '✓ Added to_name column to email_queue';
    END IF;

    -- Add body_text column if it doesn't exist
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'email_queue' AND column_name = 'body_text'
    ) THEN
        ALTER TABLE email_queue ADD COLUMN body_text TEXT;
        RAISE NOTICE '✓ Added body_text column to email_queue';
    END IF;

    -- Add body_html column if it doesn't exist
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'email_queue' AND column_name = 'body_html'
    ) THEN
        ALTER TABLE email_queue ADD COLUMN body_html TEXT;
        RAISE NOTICE '✓ Added body_html column to email_queue';
    END IF;

    -- Add request_id column if it doesn't exist
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'email_queue' AND column_name = 'request_id'
    ) THEN
        ALTER TABLE email_queue ADD COLUMN request_id INTEGER;
        RAISE NOTICE '✓ Added request_id column to email_queue';
    END IF;

    RAISE NOTICE 'Migration 112 completed successfully';
END $$;
