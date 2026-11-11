-- Add missing scheduler settings required for Plex auto-detection functionality
-- These settings are essential for the scheduler service to work properly

-- Add plex_auto_detection setting (main toggle for scheduler)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('plex_auto_detection', 'false', 'Enable automatic Plex status checking for requests', 'plex', false)
ON CONFLICT (key) DO NOTHING;

-- Add plex_detection_interval_minutes setting (how often to check)
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('plex_detection_interval_minutes', '60', 'How often to check for Plex availability (in minutes)', 'plex', false)
ON CONFLICT (key) DO NOTHING;

-- Ensure default is disabled for safety (users must explicitly enable)
-- This prevents unexpected behavior on fresh installations
UPDATE settings
SET value = 'false'
WHERE key = 'plex_auto_detection' AND value IS NULL;