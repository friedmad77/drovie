-- Migration: 215_add_putio_auto_pick
-- Created: 2026-11-14
--
-- Auto-pick for put.io (PLX-221 follow-up). When put.io is "Download with" for
-- a media type, Drovie can pick the top-scoring Jackett release itself and send
-- it to put.io, instead of waiting for an admin to choose one.
--
--   torrent_auto_pick_movies / _tv: off | auto_approved | everyone.
--     auto_approved uses users.auto_approve_movies / auto_approve_tv; admins
--     always count.
--   torrent_bulk_min_score (existing, "Minimum score to pick automatically")
--     is the score a release must reach.
--   torrent_auto_pick_max_per_hour: caps picks. Seeders need no setting of
--     their own: they weigh in the score, and under 3 is a scorer warning,
--     which auto-pick rejects.
--
-- Each request records what was picked, and when the last attempt ran (also a
-- short lease so two detectors can't pick the same request at once).

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('torrent_auto_pick_movies', 'off', 'Send the top-scoring release for a movie request to put.io without asking an admin.', 'torrents', false),
  ('torrent_auto_pick_tv', 'off', 'Send the top-scoring release for an episode request to put.io without asking an admin. Season packs are still picked by hand.', 'torrents', false),
  ('torrent_screeners', 'allow', 'Pre-release screener copies (DVDSCR, BDSCR, SCREENER). Allow them, show them in search but never pick one automatically, or skip them everywhere.', 'torrents', false),
  ('torrent_auto_pick_max_per_hour', '10', 'The most releases picked automatically in any hour, so a burst of requests cannot flood put.io.', 'torrents', false)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE requests ADD COLUMN IF NOT EXISTS auto_picked_at TIMESTAMP;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS auto_picked_release TEXT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS auto_picked_score INTEGER;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS auto_pick_attempted_at TIMESTAMP;

-- Auto-pick leaves CAMs to "Skip releases containing", so widen
-- that list's default to cover them. Only installs still on the old default
-- change; a customised list is left alone.
UPDATE settings
SET value = 'cam,camrip,hardcoded,hardsub,hc,hdcam,hdts,korsub,tc,telecine,telesync,ts',
    description = 'Words that rule a release out, separated by commas. Whole words only. Releases containing any of them are skipped in search and never picked automatically.'
WHERE key = 'torrent_exclude_terms' AND value = 'cam,hardcoded,hardsub,hc,korsub,tc,ts';

CREATE INDEX IF NOT EXISTS idx_requests_auto_picked_at ON requests (auto_picked_at) WHERE auto_picked_at IS NOT NULL;

-- DOWN migration (rollback)
-- DELETE FROM settings WHERE key IN ('torrent_auto_pick_movies', 'torrent_auto_pick_tv', 'torrent_screeners', 'torrent_auto_pick_max_per_hour');
-- ALTER TABLE requests DROP COLUMN IF EXISTS auto_picked_at, DROP COLUMN IF EXISTS auto_picked_release, DROP COLUMN IF EXISTS auto_picked_score, DROP COLUMN IF EXISTS auto_pick_attempted_at;
