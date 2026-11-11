-- Migration: Unify Torrent Availability Notification Templates
-- Description: Update torrent availability notification templates to use unified media placeholders
-- This allows torrent notifications to work for both movies and TV shows

-- =============================================
-- UPDATE TORRENT TEMPLATE SETTINGS
-- =============================================
-- Update push notification templates to use unified media placeholders
-- Change from movie-specific placeholders ({movieTitle}, {movieYear}) to unified placeholders ({mediaTitle}, {mediaType}, {mediaYear}, etc.)

UPDATE settings
SET 
  value = '{mediaEmoji} Admin: Torrents Available',
  description = 'Title for admin torrent available notifications (unified for movies/TV)'
WHERE key = 'push_template_torrent_available_title';

UPDATE settings
SET 
  value = '{torrentCount} torrent(s) found for "{mediaTitle}"{mediaYear} (requested by {requesterName})',
  description = 'Body text for admin torrent available notifications (unified for movies/TV). Uses placeholders: {mediaTitle}, {mediaType}, {mediaEmoji}, {mediaYear}, {mediaDetails}, {requesterName}, {requestId}, {torrentCount}, {bestQuality}, {bestSeeders}'
WHERE key = 'push_template_torrent_available_body';

UPDATE settings
SET 
  value = '/plex/{mediaType}/{requestId}',
  description = 'URL for admin torrent available notifications (unified for movies/TV). Uses placeholders: {requestId}, {mediaType}'
WHERE key = 'push_template_torrent_available_url';

-- =============================================
-- DOCUMENTATION COMMENTS
-- =============================================
-- Template Placeholder Reference for Torrent Availability:
-- {mediaTitle}      - The title of the content ("The Matrix" or "Breaking Bad")
-- {mediaType}       - Human-readable type ("Movie" or "TV Show")
-- {mediaEmoji}      - Content-type emoji (🎬 for movies, 📺 for TV shows)
-- {mediaYear}       - Release year formatted (" (1999)" or " (2008-2013)" for TV)
-- {mediaDetails}    - Additional details (empty for movies, episode info for TV)
-- {requestId}       - The request ID
-- {requesterName}   - Name of the person who made the request
-- {torrentCount}    - Number of torrents found
-- {bestQuality}     - Best quality found (e.g., "1080p", "4K")
-- {bestSeeders}     - Number of seeders for best torrent

-- Migration complete - Push notification and email services will need to be updated to use unified media data

