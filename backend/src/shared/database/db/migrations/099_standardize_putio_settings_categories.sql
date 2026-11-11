-- Standardize all Put.io settings to use 'putio_config' category
-- This fixes the issue where Put.io settings were scattered across multiple categories
-- and some weren't appearing in the settings UI

-- Update all Put.io settings to use the same category
UPDATE settings
SET category = 'putio_config'
WHERE key LIKE 'putio_%'
AND category != 'putio_config';

-- Verify the changes by logging which settings were updated
-- (This is informational only - the UPDATE above does the actual work)