-- Migration: Add content filtering settings
-- Created: 2025-01-05

-- Add content filtering settings
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    ('filter_adult_content', 'true', 'Filter adult/explicit content from TMDB search results', 'content_filtering', false)
ON CONFLICT (key) DO NOTHING;