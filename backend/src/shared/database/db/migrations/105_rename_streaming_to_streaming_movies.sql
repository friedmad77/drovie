-- Migration: Rename 'streaming' section ID to 'streaming-movies' for clarity and consistency
-- This migration updates all references to the streaming movies section from 'streaming' to 'streaming-movies'

-- Step 1: Update the homepage_section_order array to replace 'streaming' with 'streaming-movies'
UPDATE settings
SET value = REPLACE(value::text, '"streaming"', '"streaming-movies"')::jsonb
WHERE key = 'homepage_section_order'
  AND value::text LIKE '%"streaming"%'
  AND value::text NOT LIKE '%"streaming-movies"%';

-- Step 2: Rename section title key from 'section_title_streaming' to 'section_title_streaming-movies'
UPDATE settings
SET key = 'section_title_streaming-movies'
WHERE key = 'section_title_streaming';

-- Step 3: Clear any cached streaming movies data to ensure consistency
-- This will force a fresh fetch with the new cache key
DELETE FROM api_response_cache
WHERE cache_key = 'streaming';

-- Note: The enable_streaming_movies setting key remains unchanged as it's an internal setting
-- Only the section ID used in the UI and section ordering is being renamed