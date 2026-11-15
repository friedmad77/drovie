-- Migration: 208_add_download_provider_and_auto_approve
-- Created: 2026-11-14
--
-- "Download with" (PLX-220): one choice per media type instead of a switch per
-- download client.
--
--   download_provider_movies  radarr | putio | none
--   download_provider_tv      sonarr | putio | none
--
-- Both start as 'putio' when put.io is switched on today and 'none' otherwise,
-- so nothing changes for an existing install. putio_enabled stays and is kept
-- in sync by the settings service (true when either choice is put.io), because
-- the put.io poller and the setup wizard read it.
--
-- Auto-approve: in Radarr/Sonarr mode a request waits for an admin to approve
-- it before it is sent. These per-user flags skip that wait. Admins are always
-- auto-approved, so they need no flag. put.io mode ignores both.

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive)
SELECT 'download_provider_movies',
       CASE WHEN EXISTS (SELECT 1 FROM settings WHERE key = 'putio_enabled' AND value = 'true')
            THEN 'putio' ELSE 'none' END,
       'What downloads approved movie requests: radarr, putio or none.',
       'download_provider', false
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value, description, category, is_sensitive)
SELECT 'download_provider_tv',
       CASE WHEN EXISTS (SELECT 1 FROM settings WHERE key = 'putio_enabled' AND value = 'true')
            THEN 'putio' ELSE 'none' END,
       'What downloads approved TV requests: sonarr, putio or none.',
       'download_provider', false
ON CONFLICT (key) DO NOTHING;

ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_approve_movies BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_approve_tv BOOLEAN NOT NULL DEFAULT false;

-- DOWN migration (rollback)
-- ALTER TABLE users DROP COLUMN IF EXISTS auto_approve_tv;
-- ALTER TABLE users DROP COLUMN IF EXISTS auto_approve_movies;
-- DELETE FROM settings WHERE key IN ('download_provider_movies', 'download_provider_tv');
