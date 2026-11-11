-- Migration 115: Add mobile homepage setting
-- Add setting to enable/disable mobile-optimized homepage
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('feature_mobile_homepage_enabled', 'true', 'Enable mobile-optimized homepage with vertical grids and collapsible sections', 'feature_flags', false)
ON CONFLICT (key) DO NOTHING;
