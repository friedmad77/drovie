-- Add TV shows feature flag
-- This migration adds a setting to enable/disable TV show functionality

-- Insert TV shows feature flag setting
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('enable_tv_shows', 'false', 'Enable TV show search and request functionality', 'features', false)
ON CONFLICT (key) DO NOTHING;