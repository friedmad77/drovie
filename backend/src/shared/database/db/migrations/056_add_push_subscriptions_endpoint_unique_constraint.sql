-- Add unique constraint to push_subscriptions endpoint column
-- This enables ON CONFLICT handling for push subscription upserts

-- Only run if push_subscriptions table exists
DO $$
BEGIN
    IF EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'push_subscriptions') THEN
        -- First, remove any duplicate entries (keep the most recent one for each endpoint)
        DELETE FROM push_subscriptions
        WHERE id NOT IN (
            SELECT DISTINCT ON (endpoint) id
            FROM push_subscriptions
            ORDER BY endpoint, updated_at DESC
        );

        -- Add unique constraint on endpoint column (if it doesn't already exist)
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = 'unique_push_subscription_endpoint'
        ) THEN
            ALTER TABLE push_subscriptions
            ADD CONSTRAINT unique_push_subscription_endpoint UNIQUE (endpoint);
        END IF;
    END IF;
END $$;