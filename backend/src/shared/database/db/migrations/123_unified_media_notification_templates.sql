-- Migration: Unified Media Notification Templates
-- Description: Refactor notification templates to support both movies and TV shows using unified media placeholders
-- This allows a single set of templates to work for any content type (movies, TV shows, future media types)

-- =============================================
-- UNIFIED MEDIA TEMPLATE SETTINGS
-- =============================================
-- Add unified media available templates (works for movies AND TV shows)
-- Uses placeholders: {mediaTitle}, {mediaType}, {mediaYear}, {mediaDetails}, {mediaEmoji}

INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  -- Unified Media Available Templates
  ('push_template_media_available_title', '{mediaEmoji} {mediaType} Available!', 'Title for media available notifications (unified for movies/TV)', 'push', false),
  ('push_template_media_available_body', '"{mediaTitle}" is now ready to watch on Plex!{mediaDetails}', 'Body text for media available notifications', 'push', false),
  ('push_template_media_available_url', '/plex/requests', 'URL for media available notifications', 'push', false),

  -- Unified Request Acknowledgment Templates (already mostly unified, but adding explicit media versions)
  ('push_template_media_request_ack_title', '{mediaEmoji} Request Received', 'Title for media request acknowledgment notifications', 'push', false),
  ('push_template_media_request_ack_body', 'Your request for "{mediaTitle}" has been received!{mediaDetails}', 'Body text for media request acknowledgment', 'push', false),
  ('push_template_media_request_ack_url', '/plex/requests', 'URL for media request acknowledgment', 'push', false),

  -- Admin New Media Request Templates
  ('push_template_admin_media_request_title', '{mediaEmoji} New {mediaType} Request', 'Title for admin new request notifications', 'push', false),
  ('push_template_admin_media_request_body', '"{mediaTitle}" requested by {requesterName}{mediaDetails}', 'Body text for admin new request notifications', 'push', false),
  ('push_template_admin_media_request_url', '/plex/requests', 'URL for admin new request notifications', 'push', false),

  -- VAPID subject for unified media notifications
  ('push_vapid_subject_media_available', 'mailto:plex@plexrequest.app', 'VAPID subject for media available notifications', 'push', false)
ON CONFLICT (key) DO NOTHING;

-- =============================================
-- USER NOTIFICATION PREFERENCES - ADD UNIFIED MEDIA COLUMNS
-- =============================================
-- Add media_available columns (unified replacement for movie_available)
-- Keep existing movie_available columns for backward compatibility during transition

ALTER TABLE user_notification_preferences
ADD COLUMN IF NOT EXISTS notify_on_media_available BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS email_on_media_available BOOLEAN DEFAULT true;

-- Copy existing movie preferences to new media preferences for existing users
UPDATE user_notification_preferences
SET
  notify_on_media_available = COALESCE(notify_on_movie_available, true),
  email_on_media_available = COALESCE(email_on_movie_available, true)
WHERE notify_on_media_available IS NULL OR email_on_media_available IS NULL;

-- =============================================
-- DOCUMENTATION COMMENTS
-- =============================================
-- Template Placeholder Reference:
-- {mediaTitle}   - The title of the content ("The Matrix" or "Breaking Bad")
-- {mediaType}    - Human-readable type ("Movie" or "TV Show")
-- {mediaYear}    - Release year ("1999" or "2008-2013" for TV)
-- {mediaDetails} - Additional details (empty for movies, "Season 1: Episodes 1-5" for TV)
-- {mediaEmoji}   - Content-type emoji (🎬 for movies, 📺 for TV shows)
-- {requestId}    - The request ID for URL construction
-- {requesterName} - Name of the person who made the request

-- Migration complete - Push notification service will need to be updated to use these new templates
