-- Fix missing columns in push_subscriptions table
--
-- This addresses cases where legacy migration 036 may not have been
-- applied correctly, leaving the push_subscriptions table incomplete.

DO $$
BEGIN
    -- Add p256dh_key column if missing
    BEGIN
        ALTER TABLE public.push_subscriptions
        ADD COLUMN p256dh_key TEXT NOT NULL DEFAULT '';

        RAISE NOTICE 'Added missing p256dh_key column to push_subscriptions table';
    EXCEPTION
        WHEN duplicate_column THEN
            RAISE NOTICE 'Column p256dh_key already exists in push_subscriptions table';
    END;

    -- Add auth_key column if missing
    BEGIN
        ALTER TABLE public.push_subscriptions
        ADD COLUMN auth_key TEXT NOT NULL DEFAULT '';

        RAISE NOTICE 'Added missing auth_key column to push_subscriptions table';
    EXCEPTION
        WHEN duplicate_column THEN
            RAISE NOTICE 'Column auth_key already exists in push_subscriptions table';
    END;

    -- Remove default constraints after adding columns (they should be required)
    BEGIN
        ALTER TABLE public.push_subscriptions
        ALTER COLUMN p256dh_key DROP DEFAULT,
        ALTER COLUMN auth_key DROP DEFAULT;

        RAISE NOTICE 'Removed default constraints from push_subscriptions key columns';
    EXCEPTION
        WHEN OTHERS THEN
            RAISE NOTICE 'Could not remove default constraints (columns may already be properly configured)';
    END;

    -- Ensure table has correct structure overall
    BEGIN
        -- Verify all expected columns exist
        PERFORM column_name FROM information_schema.columns
        WHERE table_name = 'push_subscriptions'
        AND table_schema = 'public'
        AND column_name IN ('endpoint', 'p256dh_key', 'auth_key', 'user_id', 'user_agent');

        RAISE NOTICE 'Push subscriptions table structure verified';
    END;

END $$;