-- Migration: Unified Email Notification Templates
-- Description: Add unified email notification templates that work for both movies and TV shows
-- These templates use the same unified media placeholders as push notifications
-- Templates can be customized via admin settings

-- =============================================
-- UNIFIED EMAIL TEMPLATE SETTINGS
-- =============================================
-- Add unified media email templates (works for movies AND TV shows)
-- Uses placeholders: {mediaTitle}, {mediaType}, {mediaYear}, {mediaDetails}, {mediaEmoji}, {toName}, {requesterName}, etc.

INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  -- Unified Media Available Email Templates
  ('email_template_media_available_subject', '{mediaEmoji} "{mediaTitle}" is now available on Plex!', 'Email subject for media available notifications (unified for movies/TV)', 'email', false),
  ('email_template_media_available_body_text', E'Hi {toName}!\n\nGreat news! The {mediaTypeLower} "{mediaTitle}"{mediaYear} that you requested is now available on your Plex server.\n\n{mediaDetails}\n\nYou can start watching it right away!\n\nBest regards,\nDave', 'Plain text body for media available email notifications', 'email', false),
  ('email_template_media_available_body_html', '', 'HTML body template for media available email notifications (empty = use default template)', 'email', false),

  -- Unified Request Acknowledgment Email Templates
  ('email_template_media_request_ack_subject', '{mediaEmoji} {mediaType} request received: "{mediaTitle}"', 'Email subject for media request acknowledgment notifications', 'email', false),
  ('email_template_media_request_ack_body_text', E'Hi {toName}!\n\nThanks for your {mediaTypeLower} request! We''ve received your request for "{mediaTitle}"{mediaYear}.\n\nYour request has been added to the queue and will be reviewed by our team. You''ll receive another email when the {mediaTypeLower} becomes available on Plex.\n\nRequest details:\n- {mediaType}: {mediaTitle}{mediaYear}\n- Status: Wanted\n- Request ID: #{requestId}\n\nBest regards,\nDave', 'Plain text body for media request acknowledgment email notifications', 'email', false),
  ('email_template_media_request_ack_body_html', '', 'HTML body template for media request acknowledgment email notifications (empty = use default template)', 'email', false),

  -- Admin New Media Request Email Templates
  ('email_template_admin_media_request_subject', '🔔 New {mediaType} request: "{mediaTitle}"', 'Email subject for admin new media request notifications', 'email', false),
  ('email_template_admin_media_request_body_text', E'Hi {adminName}!\n\nA new {mediaTypeLower} request has been submitted and needs your review.\n\nRequest details:\n- {mediaType}: "{mediaTitle}"{mediaYear}\n- Requested by: {requesterName} ({requesterEmail})\n- Request ID: #{requestId}\n\n{mediaDetails}\n\nBest regards,\nDave', 'Plain text body for admin new media request email notifications', 'email', false),
  ('email_template_admin_media_request_body_html', '', 'HTML body template for admin new media request email notifications (empty = use default template)', 'email', false)
ON CONFLICT (key) DO NOTHING;

-- =============================================
-- DOCUMENTATION COMMENTS
-- =============================================
-- Template Placeholder Reference:
-- {mediaTitle}      - The title of the content ("The Matrix" or "Breaking Bad")
-- {mediaType}       - Human-readable type ("Movie" or "TV Show")
-- {mediaTypeLower}  - Lowercase type ("movie" or "tv show")
-- {mediaYear}       - Release year formatted (" (1999)" or " (2008-2013)" for TV)
-- {mediaDetails}    - Additional details (empty for movies, episode info for TV)
-- {mediaEmoji}      - Content-type emoji (🎬 for movies, 📺 for TV shows)
-- {requestId}       - The request ID
-- {requesterName}   - Name of the person who made the request
-- {requesterEmail}  - Email of the person who made the request
-- {toName}          - Name of the email recipient
-- {adminName}       - Name of the admin receiving the notification
-- {mediaId}         - TMDB ID of the media
-- {mediaPoster}     - URL to the media poster image
-- {mediaOverview}   - Plot/overview of the media
-- {mediaRating}     - Rating of the media
-- {mediaGenres}     - Comma-separated list of genres
-- {mediaContentRating} - Content rating (PG, R, etc.)
-- {plexUrl}         - URL to the media on Plex
-- {appUrl}          - Base URL of the application

-- Migration complete - Email service will need to be updated to use these new templates
