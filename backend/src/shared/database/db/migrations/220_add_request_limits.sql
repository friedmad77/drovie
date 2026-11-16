-- Migration: 220_add_request_limits
-- Created: 2026-11-16
--
-- Weekly request limits (PLX-291). Each person may make so many movie
-- requests and request so many TV seasons in any rolling 7 days.
--
--   request_limit_movies_weekly / request_limit_tv_weekly: the defaults.
--     0 means no limit, and both start at 0 so nothing changes on upgrade.
--   users.request_limit_movies / request_limit_tv: a per-person override.
--     NULL uses the default; 0 means no limit for that person.
--
-- Admins are never limited. Declined requests and "+1" follows don't count.

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('request_limit_movies_weekly', '0', 'How many movies each person can request in any 7 days. 0 means no limit. Admins are never limited, and you can set a different limit for anyone on the Users page.', 'general', false),
  ('request_limit_tv_weekly', '0', 'How many TV seasons each person can request in any 7 days. More episodes of a season they already asked for this week don''t count again. 0 means no limit.', 'general', false)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE users ADD COLUMN IF NOT EXISTS request_limit_movies INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS request_limit_tv INTEGER;

-- Counting a person's requests in the window.
CREATE INDEX IF NOT EXISTS idx_requests_user_requested_at ON requests (user_id, requested_at);
