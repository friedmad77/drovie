-- Migration: Add Continue Watching section settings
-- Description: Adds settings for the Continue Watching homepage section

-- Add setting for enabling/disabling continue watching section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_continue_watching', 'true', 'Enable Continue Watching section on homepage', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_continue_watching', 'Continue Watching', 'Title for Continue Watching section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Add continue-watching to the homepage section order (after user-requests)
-- This uses a regex replacement to insert 'continue-watching' after 'user-requests' in the JSON array
UPDATE settings
SET value = regexp_replace(
  value,
  '"user-requests"',
  '"user-requests", "continue-watching"'
)
WHERE key = 'homepage_section_order'
  AND value NOT LIKE '%continue-watching%';
