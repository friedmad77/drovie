-- Migration 167: Track TV PMS watch-history warmup independently of movies
-- Parallel to watch_history_warmed_at (migration 164, movies-only). A user
-- whose movies warmup has run still needs a TV warmup pass before any TV
-- "Because you watched" shelf can surface from PMS history alone.

ALTER TABLE public.user_taste_preferences
  ADD COLUMN IF NOT EXISTS tv_watch_history_warmed_at TIMESTAMP;

-- Warmup reads plex_tv_shows ORDER BY synced_at DESC LIMIT 200 once per
-- user (first-time warmup). Tiny cost up front, saves a full-table sort
-- on every warmup once the library grows past ~1k shows.
CREATE INDEX IF NOT EXISTS idx_plex_tv_shows_synced_at
  ON public.plex_tv_shows(synced_at DESC);
