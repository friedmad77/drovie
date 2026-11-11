-- Add put.io-related settings for torrent download functionality
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('putio_enabled', 'false', 'Enable put.io integration for torrent downloads', 'ui_features', false),
    ('putio_oauth_token', '', 'put.io OAuth token for API access', 'api_keys', true),
    ('putio_download_folder', '0', 'Default folder ID for put.io downloads (0 = root)', 'torrent_config', false),
    ('putio_webhook_url', '', 'Webhook URL for put.io download completion notifications', 'torrent_config', false),
    ('putio_auto_delete_after_download', 'false', 'Automatically delete files from put.io after download', 'torrent_config', false),
    ('putio_timeout', '30000', 'Timeout for put.io API requests in milliseconds', 'torrent_config', false)
ON CONFLICT (key) DO NOTHING;