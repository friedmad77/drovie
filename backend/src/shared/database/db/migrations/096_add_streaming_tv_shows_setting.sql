-- Add setting for enabling/disabling streaming TV shows section

INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('enable_streaming_tv_shows', 'true', 'Enable popular streaming TV shows section on homepage', 'ui_features', false)
ON CONFLICT (key) DO NOTHING;

-- Add section title for streaming TV shows
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('section_title_streaming_tv', 'Popular Streaming TV Shows', 'Title for streaming TV shows section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

-- Update homepage section order to include streaming-tv after streaming
UPDATE settings
SET value = '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "in-theaters", "streaming", "streaming-tv", "recently-added", "request-stats"]'
WHERE key = 'homepage_section_order';