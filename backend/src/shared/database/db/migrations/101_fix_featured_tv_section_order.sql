-- Fix the homepage section order to include featured-tv section
-- This corrects the issue where migration 100 didn't run due to section order mismatch

-- Update homepage section order to include featured-tv if it's not already there
UPDATE settings
SET value = CASE
  WHEN value::text LIKE '%"featured-tv"%' THEN value  -- Already has featured-tv, don't change
  ELSE
    -- Replace the array by adding featured-tv after featured-movies
    replace(value::text, '"featured-movies"', '"featured-movies", "featured-tv"')::text
END
WHERE key = 'homepage_section_order'
AND value::text NOT LIKE '%"featured-tv"%';  -- Only update if featured-tv is missing