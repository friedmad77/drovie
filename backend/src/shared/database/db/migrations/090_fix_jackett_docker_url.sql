-- Fix Jackett URL for Docker container communication
-- In Docker environments, services must use service names instead of localhost

-- Update Jackett URL to use Docker service name
UPDATE settings
SET value = 'http://jackett-prod:9117'
WHERE key = 'jackett_url' AND value = 'http://localhost:9117';

-- Add default Jackett URL setting if it doesn't exist
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('jackett_url', 'http://jackett-prod:9117', 'Jackett server URL for torrent search', 'external_services', false)
ON CONFLICT (key) DO NOTHING;