-- Sync missing settings from production environment
-- These settings were added to production but are missing from development

-- Add filter_adult_content setting for content filtering
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('filter_adult_content', 'true', 'Filter adult/explicit content from TMDB search results', 'content_filtering', false)
ON CONFLICT (key) DO NOTHING;

-- Add plex_public_url setting for email links
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('plex_public_url', 'https://app.plex.tv', 'Public Plex URL for email links (use https://app.plex.tv for standard web access)', 'plex_config', false)
ON CONFLICT (key) DO NOTHING;

-- Add Put.io integration settings
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('putio_auto_delete_after_download', 'false', 'Automatically delete files from put.io after download', 'torrent_config', false),
  ('putio_download_folder', '0', 'Default folder ID for put.io downloads (0 = root)', 'torrent_config', false),
  ('putio_timeout', '30000', 'Timeout for put.io API requests in milliseconds', 'torrent_config', false),
  ('putio_webhook_url', '', 'Webhook URL for put.io download completion notifications', 'torrent_config', false)
ON CONFLICT (key) DO NOTHING;

-- Move putio_enabled to ui_features category to match production
UPDATE settings
SET category = 'ui_features',
    description = 'Enable put.io integration for torrent downloads'
WHERE key = 'putio_enabled';

-- Remove test_key setting (development only)
DELETE FROM settings WHERE key = 'test_key';