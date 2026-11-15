-- Migration: 214_add_plex_episode_air_date
-- Created: 2026-11-14
--
-- Plex's air date (originallyAvailableAt) for each synced episode, so an
-- episode request can be matched to Plex by air date when Plex numbers the
-- show differently from TMDB (anime split into seasons, renumbered shows).
-- Filled in by the Plex sync as it next walks each show's episodes; rows
-- without it keep matching by season and episode number as before.

-- UP migration
ALTER TABLE plex_tv_episodes ADD COLUMN IF NOT EXISTS air_date DATE;
CREATE INDEX IF NOT EXISTS idx_plex_tv_episodes_show_air_date
  ON plex_tv_episodes (show_rating_key, air_date) WHERE is_active = true;

-- DOWN migration (rollback)
-- DROP INDEX IF EXISTS idx_plex_tv_episodes_show_air_date;
-- ALTER TABLE plex_tv_episodes DROP COLUMN IF EXISTS air_date;
