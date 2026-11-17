-- Migration: 226_update_channel_settings
-- Created: 2026-11-17
--
-- Settings › System › Updates (PLX-367, PLX-371).
--
--   update_check_enabled  ask GitHub whether a newer Drovie is on this server's channel
--   update_channel        the channel this server should run; empty follows the
--                         channel the running image came from
--   update_pin            an exact version to stay on; empty follows the channel
--
-- The app only stores the choice. Production's deploy job reads update_channel
-- and update_pin straight from this table; a self-hoster applies them by hand
-- or with an opt-in updater.

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('update_check_enabled', 'true', 'Check GitHub every six hours for a newer Drovie on this server''s release channel and tell admins.', 'updates', false),
  ('update_channel', '', 'The release channel this server should run (stable, beta or nightly). Empty follows the channel the running image came from.', 'updates', false),
  ('update_pin', '', 'An exact version to stay on instead of following the channel. Empty means follow the channel.', 'updates', false)
ON CONFLICT (key) DO NOTHING;

-- DOWN migration (rollback)
-- DELETE FROM settings WHERE key IN ('update_check_enabled', 'update_channel', 'update_pin');
