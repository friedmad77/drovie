-- Add setting for enabling/disabling recently added TV shows section
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_recently_added_tv_shows', 'true', 'Enable recently added TV shows section on homepage', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title setting
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_recently_added_tv', 'TV Shows Recently Added to Plex', 'Title for recently added TV shows section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Update homepage section order to include recently added TV shows
UPDATE settings
SET value = '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "in-theaters", "streaming", "streaming-tv", "recently-added-tv", "recently-added", "request-stats"]'
WHERE key = 'homepage_section_order'
AND value = '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "in-theaters", "streaming", "streaming-tv", "recently-added", "request-stats"]';