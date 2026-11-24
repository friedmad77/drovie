-- Migration: 229_notify_on_admin_health
-- Created: 2026-11-24
--
-- Health-check alerts (admin_health) used to ride on notify_on_new_requests,
-- so an admin who muted new-request pushes silently stopped hearing about
-- outages too. They get their own push preference. It defaults to on: an
-- admin should hear that Plex or the media share is down unless they say
-- otherwise, and NULL already reads as opted in everywhere it is checked.

-- UP migration
ALTER TABLE user_notification_preferences
  ADD COLUMN IF NOT EXISTS notify_on_admin_health BOOLEAN DEFAULT true;

-- DOWN migration (rollback)
-- ALTER TABLE user_notification_preferences DROP COLUMN IF EXISTS notify_on_admin_health;
