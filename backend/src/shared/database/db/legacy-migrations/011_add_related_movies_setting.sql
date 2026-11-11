-- Migration 011: Add Related Movies Feature Toggle Setting
-- This migration adds a setting to enable/disable the related movies component

INSERT INTO public.settings (key, value, description, category, created_at) VALUES
(
  'show_related_movies',
  'true',
  'Show related movies section on movie details pages',
  'homepage',
  CURRENT_TIMESTAMP
) ON CONFLICT (key) DO NOTHING;