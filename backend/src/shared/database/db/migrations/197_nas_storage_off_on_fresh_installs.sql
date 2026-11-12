-- Migration: 197_nas_storage_off_on_fresh_installs
--
-- NAS storage monitoring walks media folders inside the container. The seeded
-- paths (/media/Movies, /media/TV, migration 120) match the maintainer's mount;
-- a fresh self-hosted install has nothing at /media, so monitoring starts off.
-- The setup wizard's Extras step (or Settings) turns it on once the folders are
-- mounted and found.
--
-- Only an install still in first-run setup is touched: migration 195 marks any
-- install with users as set up, so existing deployments keep their value.

UPDATE settings
SET value = 'false', updated_at = CURRENT_TIMESTAMP
WHERE key = 'nas_storage_enabled'
  AND value <> 'false'
  AND NOT EXISTS (
    SELECT 1 FROM settings WHERE key = 'setup_completed' AND value = 'true'
  );

-- Clearer help text under the toggle on every install.
UPDATE settings
SET description = 'Track disk usage of your media folders. The folders must be mounted into the container.'
WHERE key = 'nas_storage_enabled';
