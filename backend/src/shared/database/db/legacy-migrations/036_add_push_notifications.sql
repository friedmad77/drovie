-- Add push notification support

-- Create push subscriptions table
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id SERIAL PRIMARY KEY,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh_key TEXT NOT NULL,
    auth_key TEXT NOT NULL,
    user_agent TEXT,
    user_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_endpoint ON push_subscriptions(endpoint);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_updated_at ON push_subscriptions(updated_at);

-- Add push notification settings
INSERT INTO public.settings (key, value, category) VALUES 
    ('push_notifications_enabled', 'false', 'push'),
    ('push_notify_user_on_request', 'true', 'push'),
    ('push_notify_admin_on_request', 'true', 'push'),
    ('push_notify_user_on_available', 'true', 'push'),
    ('push_vapid_public_key', '', 'push'),
    ('push_vapid_private_key', '', 'push')
ON CONFLICT (key) DO NOTHING;