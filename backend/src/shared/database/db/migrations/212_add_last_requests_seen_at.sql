-- Migration: 212_add_last_requests_seen_at
-- Created: 2026-11-14
--
-- When each user last opened their Requests page. The Requests badge for
-- non-admins counts their requests that became watchable on Plex after this.
-- Kept separate from last_availability_seen_at, which the "now available"
-- modal advances, so opening one never hides the other.
--
-- Existing users start at now, so the badge doesn't light up with old history.
-- New users get NULL, which reads as their created_at.

-- UP migration
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_requests_seen_at TIMESTAMPTZ;
UPDATE users SET last_requests_seen_at = CURRENT_TIMESTAMP WHERE last_requests_seen_at IS NULL;

-- DOWN migration (rollback)
-- ALTER TABLE users DROP COLUMN IF EXISTS last_requests_seen_at;
