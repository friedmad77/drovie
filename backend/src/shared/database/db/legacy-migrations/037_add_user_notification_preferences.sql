-- Add user notification preferences

-- Create user notification preferences table
CREATE TABLE IF NOT EXISTS user_notification_preferences (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    notify_on_my_requests BOOLEAN DEFAULT true,
    notify_on_movie_available BOOLEAN DEFAULT true,
    notify_on_status_changes BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, username)
);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_user_notification_preferences_user_id ON user_notification_preferences(user_id);
CREATE INDEX IF NOT EXISTS idx_user_notification_preferences_username ON user_notification_preferences(username);

-- Add user_id column to push_subscriptions table for better user association
ALTER TABLE push_subscriptions 
ADD COLUMN IF NOT EXISTS user_id_int INTEGER,
ADD COLUMN IF NOT EXISTS username TEXT;

-- Create index for user-based push subscription lookups
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id_int ON push_subscriptions(user_id_int);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_username ON push_subscriptions(username);