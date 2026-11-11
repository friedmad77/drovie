-- Remove redundant global notification type toggles
-- These are now handled by user-level preferences

-- Remove redundant email notification toggles
DELETE FROM settings WHERE key IN (
    'email_notify_user_on_request',
    'email_notify_user_on_available', 
    'email_notify_admin_on_request',
    'email_notify_admin_on_torrent_available'
);

-- Remove redundant push notification toggles
DELETE FROM settings WHERE key IN (
    'push_notify_user_on_request',
    'push_notify_admin_on_request',
    'push_notify_user_on_available', 
    'push_notify_admin_on_torrent_available'
);