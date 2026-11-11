-- Migration: Add curated lists promo section to homepage
-- Description: Adds a promotional section on the homepage to highlight curated lists

-- Add setting for enabling/disabling curated lists promo section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_curated_lists_promo', 'true', 'Enable curated lists promotional section on homepage', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_curated_lists_promo', 'Curated Lists', 'Title for curated lists promo section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Update homepage section order to include curated-lists-promo
-- Place it after featured movies but before in-theaters
UPDATE settings
SET value = '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "curated-lists-promo", "featured-tv", "in-theaters", "streaming-movies", "streaming-tv", "recently-added-tv", "recently-added-movies", "request-stats"]'
WHERE key = 'homepage_section_order';
