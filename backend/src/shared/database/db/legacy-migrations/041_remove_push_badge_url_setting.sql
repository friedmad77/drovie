-- Remove push notification badge URL setting
-- This setting is no longer configurable and uses a fixed badge

-- Remove the badge URL setting
DELETE FROM settings WHERE key = 'push_default_badge_url';