-- Add Plex detection tracking to requests table
ALTER TABLE public.requests 
ADD COLUMN IF NOT EXISTS plex_movie_key TEXT,
ADD COLUMN IF NOT EXISTS plex_detected_at TIMESTAMP;

-- Add Plex server settings
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('plex_server_url', '', 'Plex server URL (e.g., http://plex.local:32400)', 'plex_config', false),
    -- Note: plex_token already exists from migration 002, no need to add plex_server_token
    ('plex_auto_detection_enabled', 'true', 'Enable automatic detection of movies added to Plex', 'plex_config', false),
    ('plex_scan_interval_minutes', '15', 'How often to scan Plex for new movies (minutes)', 'plex_config', false),
    ('auto_archive_after_hours', '24', 'Automatically archive available requests after hours', 'plex_config', false)
ON CONFLICT (key) DO NOTHING;

-- Create index for faster Plex movie key lookups
CREATE INDEX IF NOT EXISTS idx_requests_plex_movie_key ON public.requests(plex_movie_key) WHERE plex_movie_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_requests_status_acquiring ON public.requests(status) WHERE status = 'acquiring';