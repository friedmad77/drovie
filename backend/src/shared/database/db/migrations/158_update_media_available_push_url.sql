-- Migration: Update media available push URL default
-- Description: Point media available push notifications to media detail pages

INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('push_template_media_available_url', '/plex/{mediaRoute}/{mediaId}{episodePath}', 'URL for media available notifications', 'push', false)
ON CONFLICT (key) DO UPDATE
SET value = EXCLUDED.value
WHERE settings.value IN ('/plex/requests', '/plex', '/plex/', '', '/plex/{mediaRoute}/{mediaId}');
