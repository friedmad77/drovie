-- Fix migration for recently added TV shows section
-- This migration ensures the settings are created regardless of current homepage section order

-- Add setting for enabling/disabling recently added TV shows section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_recently_added_tv_shows', 'true', 'Enable recently added TV shows section on homepage', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_recently_added_tv', 'TV Shows Recently Added to Plex', 'Title for recently added TV shows section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Simple string replacement approach to add recently-added-tv before recently-added
-- This is more reliable than complex JSON manipulation
UPDATE settings
SET value = REPLACE(value, '"recently-added"', '"recently-added-tv", "recently-added"')
WHERE key = 'homepage_section_order'
AND value LIKE '%"recently-added"%'
AND value NOT LIKE '%"recently-added-tv"%';