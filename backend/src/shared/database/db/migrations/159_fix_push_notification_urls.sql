-- Migration: Fix push notification URLs for media detail routes
-- Description: Replace requestId/mediaType path usage with mediaRoute/mediaId placeholders
-- Applies to unified push templates that may still point to request-based URLs.

-- Media Available URL
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('push_template_media_available_url', '/plex/{mediaRoute}/{mediaId}{episodePath}', 'URL for media available notifications (unified for movies/TV). Uses placeholders: {mediaRoute}, {mediaId}, {episodePath}', 'push', false)
ON CONFLICT (key) DO UPDATE
SET
  value = EXCLUDED.value,
  description = EXCLUDED.description
WHERE settings.value IS NULL
   OR settings.value ILIKE '%{requestId}%'
   OR settings.value ILIKE '%{mediaType}%'
   OR settings.value ILIKE '%/movie/%'
   OR settings.value ILIKE '%/tv/%';

-- Media Request Acknowledgment URL
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('push_template_media_request_ack_url', '/plex/{mediaRoute}/{mediaId}{episodePath}', 'URL for media request acknowledgment notifications (unified for movies/TV). Uses placeholders: {mediaRoute}, {mediaId}, {episodePath}', 'push', false)
ON CONFLICT (key) DO UPDATE
SET
  value = EXCLUDED.value,
  description = EXCLUDED.description
WHERE settings.value IS NULL
   OR settings.value ILIKE '%{requestId}%'
   OR settings.value ILIKE '%{mediaType}%'
   OR settings.value ILIKE '%/movie/%'
   OR settings.value ILIKE '%/tv/%';

-- Admin New Media Request URL
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('push_template_admin_media_request_url', '/plex/{mediaRoute}/{mediaId}{episodePath}', 'URL for admin new media request notifications (unified for movies/TV). Uses placeholders: {mediaRoute}, {mediaId}, {episodePath}', 'push', false)
ON CONFLICT (key) DO UPDATE
SET
  value = EXCLUDED.value,
  description = EXCLUDED.description
WHERE settings.value IS NULL
   OR settings.value ILIKE '%{requestId}%'
   OR settings.value ILIKE '%{mediaType}%'
   OR settings.value ILIKE '%/movie/%'
   OR settings.value ILIKE '%/tv/%';

-- Admin Torrent Available URL
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('push_template_torrent_available_url', '/plex/{mediaRoute}/{mediaId}{episodePath}', 'URL for admin torrent available notifications (unified for movies/TV). Uses placeholders: {mediaRoute}, {mediaId}, {episodePath}', 'push', false)
ON CONFLICT (key) DO UPDATE
SET
  value = EXCLUDED.value,
  description = EXCLUDED.description
WHERE settings.value IS NULL
   OR settings.value ILIKE '%{requestId}%'
   OR settings.value ILIKE '%{mediaType}%'
   OR settings.value ILIKE '%/movie/%'
   OR settings.value ILIKE '%/tv/%';
