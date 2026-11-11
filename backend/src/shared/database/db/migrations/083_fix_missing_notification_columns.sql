-- Migration 083: Fix missing notification and timestamp columns
-- Addresses production errors:
-- 1. column r.notification_sent_at does not exist (in tv requests)
-- 2. column "updated_at" does not exist (in push_subscriptions)

DO $$
BEGIN
    RAISE NOTICE 'Starting migration 083: Fixing missing notification and timestamp columns...';

    -- =====================================================
    -- TV_REQUESTS TABLE - Add notification_sent_at column
    -- =====================================================

    -- Add notification_sent_at column to tv_requests if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'tv_requests'
        AND column_name = 'notification_sent_at'
    ) THEN
        ALTER TABLE public.tv_requests ADD COLUMN notification_sent_at TIMESTAMP WITH TIME ZONE;
        RAISE NOTICE 'Added notification_sent_at column to tv_requests table';
    ELSE
        RAISE NOTICE 'notification_sent_at column already exists in tv_requests table';
    END IF;

    -- Add same column to tv_episode_requests for consistency
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'tv_episode_requests'
        AND column_name = 'notification_sent_at'
    ) THEN
        ALTER TABLE public.tv_episode_requests ADD COLUMN notification_sent_at TIMESTAMP WITH TIME ZONE;
        RAISE NOTICE 'Added notification_sent_at column to tv_episode_requests table';
    ELSE
        RAISE NOTICE 'notification_sent_at column already exists in tv_episode_requests table';
    END IF;

    -- =====================================================
    -- PUSH_SUBSCRIPTIONS TABLE - Add updated_at column
    -- =====================================================

    -- Add updated_at column to push_subscriptions if it doesn't exist
    IF NOT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'push_subscriptions'
        AND column_name = 'updated_at'
    ) THEN
        ALTER TABLE public.push_subscriptions ADD COLUMN updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
        RAISE NOTICE 'Added updated_at column to push_subscriptions table';
    ELSE
        RAISE NOTICE 'updated_at column already exists in push_subscriptions table';
    END IF;

    -- Create indexes for new timestamp columns
    CREATE INDEX IF NOT EXISTS idx_tv_requests_notification_sent_at ON public.tv_requests(notification_sent_at);
    CREATE INDEX IF NOT EXISTS idx_tv_episode_requests_notification_sent_at ON public.tv_episode_requests(notification_sent_at);
    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_updated_at ON public.push_subscriptions(updated_at);

    RAISE NOTICE 'Migration 083 completed: Fixed missing notification and timestamp columns';

END;
$$;