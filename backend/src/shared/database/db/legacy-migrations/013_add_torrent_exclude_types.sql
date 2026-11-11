-- Add torrent exclude types setting for filtering unwanted release types
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('torrent_exclude_types', 'TS,CAM,HDCAM,R5,HDTS,CAMRIP,TELESYNC,WORKPRINT,TELECINE', 'Comma-separated list of torrent types to exclude from search results (e.g., TS, CAM, HDCAM)', 'torrent_config', false)
ON CONFLICT (key) DO NOTHING;