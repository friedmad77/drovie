-- Migration: Add Fanart.tv API key setting
-- This enables fetching clearLogo and square images from Fanart.tv for movies not in Plex

-- Add the fanart_api_key setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES (
  'fanart_api_key',
  '',
  'Fanart.tv API key for fetching high-quality movie artwork (clearLogo, square images). Get a free key at https://fanart.tv/get-an-api-key/',
  'external_apis',
  true
)
ON CONFLICT (key) DO NOTHING;

-- Fix category if it was previously set to 'integrations'
UPDATE settings SET category = 'external_apis' WHERE key = 'fanart_api_key' AND category = 'integrations';
