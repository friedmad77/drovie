-- Fix Put.io settings categories
-- Move Put.io settings from 'torrent_config' to proper categories

-- Move Put.io OAuth token to api_keys category (it's already there, but ensuring consistency)
UPDATE public.settings SET 
  category = 'api_keys'
WHERE key = 'putio_oauth_token';

-- Move Put.io configuration settings to putio_config category
UPDATE public.settings SET 
  category = 'putio_config'
WHERE key IN (
  'putio_download_folder',
  'putio_webhook_url', 
  'putio_auto_delete_after_download',
  'putio_timeout'
);

-- Move Put.io enabled flag to ui_features category (it's already there, but ensuring consistency)
UPDATE public.settings SET 
  category = 'ui_features'
WHERE key = 'putio_enabled';