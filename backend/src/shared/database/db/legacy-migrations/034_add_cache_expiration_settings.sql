-- Add cache expiration settings for configurable cache duration
-- These settings control how long different types of data are cached

INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
(
  'cache_movie_data_hours', 
  '24', 
  'How long to cache movie data from TMDB and other sources (in hours)', 
  'cache_config', 
  false
),
(
  'cache_settings_minutes', 
  '5', 
  'How long to cache application settings (in minutes)', 
  'cache_config', 
  false
)
ON CONFLICT (key) DO UPDATE SET
  description = EXCLUDED.description,
  category = EXCLUDED.category;