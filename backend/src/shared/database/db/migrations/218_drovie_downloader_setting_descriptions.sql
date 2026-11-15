-- Migration: 218_drovie_downloader_setting_descriptions
-- Created: 2026-11-15
--
-- PLX-268. Drovie Downloader gets its own card under Settings › Download
-- client, and the put.io download folder becomes a folder picker. The help
-- text still said "library processor" and "folder ID".

-- UP migration
UPDATE settings SET description = 'Only mark a request available once Drovie Downloader reports the file is in your library, not as soon as put.io finishes.'
  WHERE key = 'processor_status_enabled';
UPDATE settings SET description = 'If Drovie Downloader never confirms, mark the request available anyway after this long.'
  WHERE key = 'processor_landing_timeout_minutes';
UPDATE settings SET description = 'The put.io folder new downloads go into. 0 is the top of your account.'
  WHERE key = 'putio_download_folder';

-- DOWN migration (rollback)
-- Descriptions only; nothing to undo.
