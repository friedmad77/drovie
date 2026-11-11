-- Add customizable push notification content templates
-- Allows configuration of title, body, and URL for each notification type

-- Insert notification content template settings
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
    -- User Request Acknowledgment
    ('push_template_request_ack_title', '🎬 Request Received', 'Title for user request acknowledgment notifications', 'push', false),
    ('push_template_request_ack_body', 'Your request for "{movieTitle}" has been received!', 'Body text for user request acknowledgment notifications. Variables: {movieTitle}, {movieYear}', 'push', false),
    ('push_template_request_ack_url', '/plex/movie/{requestId}', 'URL for user request acknowledgment notifications. Variables: {requestId}', 'push', false),
    
    -- Admin New Request
    ('push_template_admin_request_title', '🔔 New Movie Request', 'Title for admin new request notifications', 'push', false),
    ('push_template_admin_request_body', '"{movieTitle}" requested by {requesterName}', 'Body text for admin new request notifications. Variables: {movieTitle}, {movieYear}, {requesterName}', 'push', false),
    ('push_template_admin_request_url', '/plex/movie/{requestId}', 'URL for admin new request notifications. Variables: {requestId}', 'push', false),
    
    -- Movie Available
    ('push_template_movie_available_title', '🎉 Movie Available!', 'Title for movie available notifications', 'push', false),
    ('push_template_movie_available_body', '"{movieTitle}" is now ready to watch on Plex!', 'Body text for movie available notifications. Variables: {movieTitle}, {movieYear}', 'push', false),
    ('push_template_movie_available_url', '/plex/movie/{requestId}', 'URL for movie available notifications. Variables: {requestId}', 'push', false),
    
    -- Admin Torrent Available
    ('push_template_torrent_available_title', '🎯 Admin: Torrents Available', 'Title for admin torrent available notifications', 'push', false),
    ('push_template_torrent_available_body', '{torrentCount} torrent(s) found for "{movieTitle}" (requested by {requesterName})', 'Body text for admin torrent available notifications. Variables: {movieTitle}, {movieYear}, {requesterName}, {torrentCount}, {bestQuality}, {bestSeeders}', 'push', false),
    ('push_template_torrent_available_url', '/plex/movie/{requestId}', 'URL for admin torrent available notifications. Variables: {requestId}', 'push', false)
ON CONFLICT (key) DO NOTHING;