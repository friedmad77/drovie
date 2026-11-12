-- Migration: 198_plex_sync_on_for_fresh_installs
--
-- A fresh database runs legacy migration 056 first, which seeds
-- plex_sync_enabled = 'false' (069 and 071 then skip it on conflict). Library
-- sync is what marks requests available and fills the "On Plex" badges, so a
-- new install should have it on. Until a Plex server is chosen in the wizard,
-- each tick just logs that Plex isn't configured and skips.
--
-- Only an install still in first-run setup is touched: migration 195 marks any
-- install with users as set up, so existing deployments keep their value.

UPDATE settings
SET value = 'true', updated_at = CURRENT_TIMESTAMP
WHERE key = 'plex_sync_enabled'
  AND value <> 'true'
  AND NOT EXISTS (
    SELECT 1 FROM settings WHERE key = 'setup_completed' AND value = 'true'
  );
