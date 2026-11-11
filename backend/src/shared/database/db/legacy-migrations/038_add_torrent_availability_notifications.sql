-- Add email and push notification settings for torrent availability

-- Add admin email notification setting for torrent availability
INSERT INTO public.settings (key, value, description, category) VALUES 
    ('email_notify_admin_on_torrent_available', 'true', 'Send notification email to admins when torrents become available for requested movies', 'email_config')
ON CONFLICT (key) DO NOTHING;

-- Add admin push notification setting for torrent availability  
INSERT INTO public.settings (key, value, description, category) VALUES 
    ('push_notify_admin_on_torrent_available', 'true', 'Send push notifications to admins when torrents become available for requested movies', 'notification_config')
ON CONFLICT (key) DO NOTHING;

