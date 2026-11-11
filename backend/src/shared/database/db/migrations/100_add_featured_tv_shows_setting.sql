-- Add setting for enabling/disabling featured TV shows section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_featured_tv_shows', 'true', 'Enable featured TV shows section on homepage', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_featured_tv', 'Trending TV Shows This Week', 'Title for featured TV shows section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Update homepage section order to include featured TV shows
UPDATE settings
SET value = '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "featured-tv", "in-theaters", "streaming", "streaming-tv", "recently-added-tv", "recently-added", "request-stats"]'
WHERE key = 'homepage_section_order'
AND value = '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "in-theaters", "streaming", "streaming-tv", "recently-added-tv", "recently-added", "request-stats"]';