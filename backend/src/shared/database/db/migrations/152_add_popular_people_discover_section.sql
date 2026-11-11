-- Migration: Add popular people discover section
-- Description: Adds a new Discover page section that displays popular people from TMDB

-- Add setting for enabling/disabling the popular people section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_popular_people', 'true', 'Enable popular people section on Discover page', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_popular_people', 'Popular People', 'Title for popular people section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Update homepage section order to include popular-people (global order used by Discover filtering)
UPDATE settings
SET value = CASE
  WHEN value::text LIKE '%"popular-people"%' THEN value
  -- Prefer placing after featured-tv when present
  WHEN value::text LIKE '%"featured-tv"%' THEN replace(value::text, '"featured-tv"', '"featured-tv", "popular-people"')::text
  -- Fallback: place after featured-movies if featured-tv isn't present
  WHEN value::text LIKE '%"featured-movies"%' THEN replace(value::text, '"featured-movies"', '"featured-movies", "popular-people"')::text
  ELSE value
END
WHERE key = 'homepage_section_order'
AND value IS NOT NULL
AND value::text NOT LIKE '%"popular-people"%';

