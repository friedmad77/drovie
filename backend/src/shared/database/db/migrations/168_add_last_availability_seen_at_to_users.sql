-- Migration 168: Add last_availability_seen_at column to users table
-- Tracks when the user last acknowledged the "newly available" announcement modal,
-- so we can show them only requests that became available since then.

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 168: Adding last_availability_seen_at column to users table...';

    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'users'
          AND column_name = 'last_availability_seen_at'
    ) THEN
        ALTER TABLE public.users
            ADD COLUMN last_availability_seen_at TIMESTAMP WITH TIME ZONE;
        RAISE NOTICE 'Added last_availability_seen_at column to users table';
    ELSE
        RAISE NOTICE 'last_availability_seen_at column already exists on users table';
    END IF;

    -- Initialize existing users to NOW() so the feature rollout does not surface
    -- a backlog of previously-available requests on first login.
    UPDATE public.users
       SET last_availability_seen_at = CURRENT_TIMESTAMP
     WHERE last_availability_seen_at IS NULL;

    RAISE NOTICE 'Migration 168 completed: last_availability_seen_at column ensured';
END;
$$;
