-- Migration: Move webhook settings to plex_config category
-- Webhooks trigger Plex availability checks, so they belong with Plex configuration

-- Update existing webhook settings to use plex_config category
UPDATE settings
SET category = 'plex_config'
WHERE key IN ('webhook_enabled', 'webhook_api_key', 'webhook_ip_whitelist', 'webhook_rate_limit')
AND category = 'webhooks';

-- Note: This is safe to run multiple times as it only updates if category is 'webhooks'