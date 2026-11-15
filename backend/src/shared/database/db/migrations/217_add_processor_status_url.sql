-- Migration: 217_add_processor_status_url
-- Created: 2026-11-15
--
-- Drovie Downloader packaging (PLX-238). Drovie reads the Downloader's status
-- service for final-mile progress, at an address it used to guess: loopback,
-- or host.docker.internal in a container. That guess only works on Docker
-- Desktop for Mac; on Linux, or with the Downloader in its own container or on
-- another machine, Drovie silently fell back to put.io's COMPLETED.
--
--   processor_status_url: the status service's address. Blank means
--     PUTIO_STATUSD_URL from the environment, then the old guess. A saved
--     value wins over the environment, like every other setting.

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('processor_status_url', '', 'Address of Drovie Downloader''s status service, for example http://downloader:9494. Leave blank to use PUTIO_STATUSD_URL, or the default for a Downloader on this machine.', 'putio_config', false)
ON CONFLICT (key) DO NOTHING;

-- DOWN migration (rollback)
-- DELETE FROM settings WHERE key = 'processor_status_url';
