-- Add email delivery method settings and ensure notification toggle settings exist
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    -- Email delivery method settings
    ('email_delivery_user_request', 'immediate', 'Delivery method for user request acknowledgment emails (immediate/queued)', 'email_config', false),
    ('email_delivery_admin_request', 'immediate', 'Delivery method for admin new request notification emails (immediate/queued)', 'email_config', false),
    ('email_delivery_movie_available', 'queued', 'Delivery method for movie available notification emails (immediate/queued)', 'email_config', false),
    -- Ensure email notification toggle settings exist (from migration 010)
    ('email_notifications_enabled', 'true', 'Enable email notifications for movie requests', 'email_config', false),
    ('email_notify_user_on_request', 'true', 'Send acknowledgment email to user when they request a movie', 'email_config', false),
    ('email_notify_user_on_available', 'true', 'Send notification email to user when their requested movie becomes available', 'email_config', false),
    ('email_notify_admin_on_request', 'true', 'Send notification email to admins when a new movie is requested', 'email_config', false),
    ('email_app_url', 'http://localhost:3000', 'Application URL for links in emails', 'email_config', false)
ON CONFLICT (key) DO NOTHING;