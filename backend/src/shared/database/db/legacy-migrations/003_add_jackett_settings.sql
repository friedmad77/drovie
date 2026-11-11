-- Add Jackett-related settings for torrent search functionality
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('enable_trending_movies', 'true', 'Show trending movies section on homepage', 'ui_features', false),
    ('enable_recently_added', 'true', 'Show recently added movies section on homepage', 'ui_features', false),
    ('jackett_url', 'http://plex-request-jackett:9117', 'Jackett server URL for torrent search', 'torrent_config', false),
    ('jackett_api_key', '', 'Jackett API key for torrent indexer access', 'torrent_config', true),
    ('enable_torrent_search', 'true', 'Enable torrent search functionality for admin users', 'ui_features', false),
    ('jackett_timeout', '10000', 'Timeout for Jackett API requests in milliseconds', 'torrent_config', false),
    ('torrent_trackers_configured', '', 'Comma-separated list of configured private trackers', 'torrent_config', false)
ON CONFLICT (key) DO NOTHING;