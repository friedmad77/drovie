-- Migration: Add notification preference columns to user_notification_preferences table
-- Description: Add individual notification preference columns for granular control over email and push notifications

-- Add username column if it doesn't exist
ALTER TABLE user_notification_preferences
ADD COLUMN IF NOT EXISTS username VARCHAR(255);

-- Add push notification preference columns
ALTER TABLE user_notification_preferences
ADD COLUMN IF NOT EXISTS notify_on_my_requests BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS notify_on_movie_available BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS notify_on_new_requests BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS notify_on_torrent_available BOOLEAN DEFAULT true;

-- Add email notification preference columns
ALTER TABLE user_notification_preferences
ADD COLUMN IF NOT EXISTS email_on_my_requests BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS email_on_movie_available BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS email_on_new_requests BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS email_on_torrent_available BOOLEAN DEFAULT true;

-- Update the unique constraint to include username
-- First drop the old constraint if it exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_notification_preferences_user_id_key') THEN
        ALTER TABLE user_notification_preferences DROP CONSTRAINT user_notification_preferences_user_id_key;
    END IF;
END $$;

-- Add the new constraint only if it doesn't exist
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_notification_preferences_user_id_username_key') THEN
        ALTER TABLE user_notification_preferences ADD CONSTRAINT user_notification_preferences_user_id_username_key UNIQUE (user_id, username);
    END IF;
END $$;

-- Populate username for existing records
UPDATE user_notification_preferences unp
SET username = u.username
FROM users u
WHERE unp.user_id = u.id AND unp.username IS NULL;
