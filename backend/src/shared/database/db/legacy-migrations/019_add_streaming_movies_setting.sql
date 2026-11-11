-- Migration 019: Add Streaming Movies Feature Toggle Setting
-- This migration adds a setting to enable/disable the streaming movies component

INSERT INTO public.settings (key, value, description, category, created_at) VALUES
(
  'show_streaming_movies',
  'true',
  'Show trending streaming movies section on homepage',
  'homepage',
  CURRENT_TIMESTAMP
) ON CONFLICT (key) DO NOTHING;