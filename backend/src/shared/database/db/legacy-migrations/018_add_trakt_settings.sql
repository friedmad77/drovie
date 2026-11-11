-- Add Trakt.tv API settings for better movie recommendations
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('trakt_client_id', '', 'Trakt.tv OAuth Client ID for movie recommendations', 'api_config', true),
    ('trakt_client_secret', '', 'Trakt.tv OAuth Client Secret for movie recommendations', 'api_config', true)
ON CONFLICT (key) DO NOTHING;