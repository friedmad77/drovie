-- Fix push notification URL templates to use movieId instead of requestId
-- The movie details page uses TMDB ID in the URL structure

-- Update URL templates to use movieId (TMDB ID) instead of requestId
UPDATE public.settings SET 
    value = '/plex/movie/{movieId}',
    description = 'URL for user request acknowledgment notifications. Variables: {movieId}, {movieTitle}, {movieYear}'
WHERE key = 'push_template_request_ack_url';

UPDATE public.settings SET 
    value = '/plex/movie/{movieId}',
    description = 'URL for admin new request notifications. Variables: {movieId}, {movieTitle}, {movieYear}'
WHERE key = 'push_template_admin_request_url';

UPDATE public.settings SET 
    value = '/plex/movie/{movieId}',
    description = 'URL for movie available notifications. Variables: {movieId}, {movieTitle}, {movieYear}'
WHERE key = 'push_template_movie_available_url';

UPDATE public.settings SET 
    value = '/plex/movie/{movieId}',
    description = 'URL for admin torrent available notifications. Variables: {movieId}, {movieTitle}, {movieYear}'
WHERE key = 'push_template_torrent_available_url';