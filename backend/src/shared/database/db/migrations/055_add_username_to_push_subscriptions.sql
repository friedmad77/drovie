-- Add username column to push_subscriptions table
-- This column stores the username for easier identification and management of push subscriptions

-- Only run if push_subscriptions table exists
DO $$
BEGIN
    IF EXISTS (SELECT FROM information_schema.tables WHERE table_name = 'push_subscriptions') THEN
        -- Add username column
        ALTER TABLE push_subscriptions
        ADD COLUMN IF NOT EXISTS username VARCHAR(255);

        -- Create index for better query performance
        CREATE INDEX IF NOT EXISTS idx_push_subscriptions_username
        ON push_subscriptions(username);

        -- Populate the username column for existing rows based on user_id
        -- Handle both user_id (integer) and user_id_int (integer) columns safely
        UPDATE push_subscriptions
        SET username = users.username
        FROM users
        WHERE (
          (push_subscriptions.user_id IS NOT NULL AND push_subscriptions.user_id::integer = users.id)
          OR
          (push_subscriptions.user_id_int IS NOT NULL AND push_subscriptions.user_id_int = users.id)
        )
        AND push_subscriptions.username IS NULL;
    END IF;
END $$;