-- Migration: Remove duplicate push notifications feature flag
-- The feature_push_notifications_enabled setting in feature_flags is a duplicate
-- of push_notifications_enabled which is already in the push category and acts
-- as the master switch for push notification settings.

-- Delete the duplicate feature flag
DELETE FROM settings WHERE key = 'feature_push_notifications_enabled';
