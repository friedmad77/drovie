-- Add all missing torrent exclusion and configuration settings
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('torrent_exclude_types', 'TS,CAM,HDCAM,R5,HDTS,CAMRIP,TELESYNC,WORKPRINT,TELECINE', 'Comma-separated list of torrent types to exclude from search results (e.g., TS, CAM, HDCAM)', 'torrent_config', false),
    ('torrent_exclude_keywords', 'KORSUB,HC,HARDCODED,HARDSUB', 'Comma-separated list of keywords to exclude from torrent search results', 'torrent_config', false),
    ('torrent_categories', '2000', 'Comma-separated list of Jackett category IDs to search (2000=Movies)', 'torrent_config', false),
    ('torrent_min_seeders', '1', 'Minimum number of seeders required for torrent results', 'torrent_config', false),
    ('torrent_max_results', '50', 'Maximum number of torrent results to return per search', 'torrent_config', false)
ON CONFLICT (key) DO NOTHING;