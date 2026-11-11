-- Ensure Trakt API settings exist for streaming integration
-- These are needed for movie recommendation and streaming service data

-- Add Trakt client ID setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('trakt_client_id', '', 'Trakt.tv client ID for streaming service integration', 'external_apis', true)
ON CONFLICT (key) DO NOTHING;

-- Add Trakt client secret setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('trakt_client_secret', '', 'Trakt.tv client secret for API access', 'external_apis', true)
ON CONFLICT (key) DO NOTHING;