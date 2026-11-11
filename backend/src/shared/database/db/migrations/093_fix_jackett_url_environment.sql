-- Fix Jackett URL to be environment-aware
-- Production should use jackett-prod:9117, development should use localhost:9117

-- This migration doesn't change anything directly since environment-specific
-- URLs should be managed by deployment scripts or environment setup

-- For development: URLs should be localhost-based
-- For production: URLs should use Docker service names

-- We'll revert the blanket change from migration 090 and let each environment
-- set appropriate URLs during deployment/setup

-- Set a sensible default that works for both local Docker and development
UPDATE settings
SET value = CASE
  WHEN value LIKE '%jackett-prod%' THEN 'http://localhost:9117'
  ELSE value
END
WHERE key = 'jackett_url';

-- Ensure a default exists if no setting is present
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES ('jackett_url', 'http://localhost:9117', 'Jackett server URL for torrent search', 'external_services', false)
ON CONFLICT (key) DO NOTHING;