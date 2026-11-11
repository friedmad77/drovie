-- Migration: Rename recently-added section to recently-added-movies
-- Description: Updates section title key for consistency with recently-added-tv naming

-- Update the section title key from recently_added to recently_added_movies
UPDATE settings
SET key = 'section_title_recently_added_movies'
WHERE key = 'section_title_recently_added';

-- Update homepage section order to use the new section ID
UPDATE settings
SET value = REPLACE(value::text, '"recently-added"', '"recently-added-movies"')::jsonb
WHERE key = 'homepage_section_order';
