-- Migration: Add For You section settings (PlexDrop Phase 3 web UI)
-- Description: Seeds the enable flag + default title for the personalized
--              "For You" Discover shelves, and inserts 'for-you' into the
--              persisted homepage_section_order so admins can reorder it
--              alongside other Discover sections.

-- Add setting for enabling/disabling the For You section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_for_you', 'true', 'Enable For You personalized shelves on Discover page', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting (admin-editable default label)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_for_you', 'For You', 'Title for For You section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Insert 'for-you' into homepage_section_order immediately before 'featured-movies'
-- so it becomes the first Discover-page shelf. If 'featured-movies' isn't present
-- for some reason, fall back to appending to the end of the array.
UPDATE settings
SET value = regexp_replace(
  value,
  '"featured-movies"',
  '"for-you", "featured-movies"'
)
WHERE key = 'homepage_section_order'
  AND value NOT LIKE '%for-you%'
  AND value LIKE '%featured-movies%';

UPDATE settings
SET value = regexp_replace(
  value,
  '\]$',
  ', "for-you"]'
)
WHERE key = 'homepage_section_order'
  AND value NOT LIKE '%for-you%';
