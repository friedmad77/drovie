-- Add advanced push notification settings for subscription expiry and content customization

-- Subscription Management Settings
INSERT INTO public.settings (key, value, description, category) VALUES 
    ('push_subscription_expiry_days', '30', 'Number of days after which push subscriptions are considered expired', 'push'),
    ('push_auto_cleanup_enabled', 'false', 'Automatically remove expired push subscriptions', 'push'),
    ('push_auto_cleanup_interval_hours', '24', 'Hours between automatic cleanup of expired subscriptions', 'push')
ON CONFLICT (key) DO NOTHING;

-- Notification Content Settings
INSERT INTO public.settings (key, value, description, category) VALUES 
    ('push_default_icon_url', '/plex/images/plex-request-icon-192.png', 'Default icon URL for push notifications', 'push'),
    ('push_default_badge_url', '/plex/images/plex-request-badge-72.png', 'Default badge URL for push notifications', 'push'),
    ('push_app_name', 'Plex Request', 'Application name shown in push notifications', 'push'),
    ('push_require_interaction_admin', 'true', 'Require user interaction for admin notifications', 'push'),
    ('push_require_interaction_user', 'false', 'Require user interaction for user notifications', 'push')
ON CONFLICT (key) DO NOTHING;

-- Notification Behavior Settings
INSERT INTO public.settings (key, value, description, category) VALUES 
    ('push_enable_vibration', 'true', 'Enable vibration for push notifications', 'push'),
    ('push_vibration_pattern', '200,100,200', 'Vibration pattern in milliseconds (comma-separated)', 'push'),
    ('push_enable_sound', 'true', 'Enable sound for push notifications', 'push')
ON CONFLICT (key) DO NOTHING;