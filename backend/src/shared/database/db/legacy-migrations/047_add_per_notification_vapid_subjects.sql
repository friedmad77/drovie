-- Add per-notification type VAPID subjects for customizable sender identity
-- Each notification type can have its own "From X" sender line

-- User Request Acknowledgment VAPID subject
INSERT INTO public.settings (key, value, description, category, created_at, updated_at) 
VALUES (
    'push_vapid_subject_user_ack', 
    'mailto:notifications@example.com', 
    'VAPID subject for user request acknowledgment notifications (sender identity)', 
    'push', 
    NOW(), 
    NOW()
) ON CONFLICT (key) DO NOTHING;

-- Admin New Request VAPID subject
INSERT INTO public.settings (key, value, description, category, created_at, updated_at) 
VALUES (
    'push_vapid_subject_admin_request', 
    'mailto:admin@example.com', 
    'VAPID subject for admin new request notifications (sender identity)', 
    'push', 
    NOW(), 
    NOW()
) ON CONFLICT (key) DO NOTHING;

-- Movie Available VAPID subject
INSERT INTO public.settings (key, value, description, category, created_at, updated_at) 
VALUES (
    'push_vapid_subject_movie_available', 
    'mailto:plex@example.com', 
    'VAPID subject for movie available notifications (sender identity)', 
    'push', 
    NOW(), 
    NOW()
) ON CONFLICT (key) DO NOTHING;

-- Torrent Available VAPID subject
INSERT INTO public.settings (key, value, description, category, created_at, updated_at) 
VALUES (
    'push_vapid_subject_torrent_available', 
    'mailto:downloads@example.com', 
    'VAPID subject for torrent available notifications (sender identity)', 
    'push', 
    NOW(), 
    NOW()
) ON CONFLICT (key) DO NOTHING;

-- Keep the global fallback setting for backward compatibility
UPDATE public.settings 
SET description = 'Global fallback VAPID subject for push notifications (used when per-type not configured)'
WHERE key = 'push_vapid_subject';