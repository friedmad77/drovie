-- =============================================
-- BASELINE SETTINGS DATA
-- =============================================
-- This migration adds all default settings that should exist in a fresh database
-- These are the accumulation of all legacy migrations 002-064

-- Ensure settings table exists (defensive programming for baseline schema issues)
CREATE TABLE IF NOT EXISTS public.settings (
    id integer NOT NULL,
    key character varying(255) NOT NULL,
    value text,
    description text,
    category character varying(100) DEFAULT 'general'::character varying,
    is_sensitive boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);

-- Ensure sequence exists
CREATE SEQUENCE IF NOT EXISTS public.settings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Ensure sequence ownership
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_depend d
        JOIN pg_class c ON c.oid = d.objid
        JOIN pg_attribute a ON a.attnum = d.objsubid AND a.attrelid = c.oid
        WHERE c.relname = 'settings' AND a.attname = 'id'
    ) THEN
        ALTER SEQUENCE public.settings_id_seq OWNED BY public.settings.id;
    END IF;
END $$;

-- Ensure default value for id column
ALTER TABLE ONLY public.settings ALTER COLUMN id SET DEFAULT nextval('public.settings_id_seq'::regclass);

-- Ensure constraints exist
DO $$
BEGIN
    -- Add primary key if it doesn't exist
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_pkey') THEN
        ALTER TABLE ONLY public.settings ADD CONSTRAINT settings_pkey PRIMARY KEY (id);
    END IF;

    -- Add unique key constraint if it doesn't exist
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_key_key') THEN
        ALTER TABLE ONLY public.settings ADD CONSTRAINT settings_key_key UNIQUE (key);
    END IF;
END $$;

-- Ensure indexes exist
CREATE INDEX IF NOT EXISTS idx_settings_category ON public.settings USING btree (category);
CREATE INDEX IF NOT EXISTS idx_settings_key ON public.settings USING btree (key);

-- Insert default settings data with conflict handling
INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
  -- UI Features and Homepage Management
  ('enable_request_statistics', 'true', 'Show request statistics section on homepage', 'ui_features', false),
  ('enable_trending_movies', 'true', 'Show trending movies section on homepage', 'ui_features', false),
  ('enable_recently_added', 'true', 'Show recently added movies section on homepage', 'ui_features', false),
  ('enable_torrent_search', 'true', 'Enable torrent search functionality for admin users', 'ui_features', false),
  ('enable_related_movies', 'true', 'Show related movies section on movie detail pages', 'ui_features', false),
  ('enable_in_theaters', 'true', 'Show now playing in theaters section on homepage', 'ui_features', false),
  ('enable_streaming_movies', 'true', 'Show popular streaming movies section on homepage', 'ui_features', false),
  ('enable_tv_shows', 'true', 'Enable TV show request functionality', 'ui_features', false),

  -- API Keys
  ('tmdb_api_key', '', 'The Movie Database API key', 'api_keys', true),
  ('omdb_api_key', '', 'Open Movie Database API key for Rotten Tomatoes ratings', 'api_keys', true),

  -- Plex Configuration
  ('plex_server_url', 'http://localhost:32400', 'Plex Media Server URL', 'plex_config', false),
  ('plex_token', '', 'Plex authentication token', 'plex_config', true),
  ('plex_server_name', 'Plex Media Server', 'Name of the Plex server', 'plex_config', false),
  ('plex_server_machine_id', '', 'Plex server machine identifier', 'plex_config', false),
  ('plex_sync_enabled', 'true', 'Enable automatic Plex library synchronization', 'plex_config', false),
  ('plex_sync_interval_hours', '24', 'Hours between Plex library sync operations', 'plex_config', false),
  ('plex_sync_interval_minutes', '60', 'Minutes between Plex library sync operations', 'plex_config', false),
  ('plex_movie_libraries', '[]', 'JSON array of Plex movie library section IDs', 'plex_config', false),
  ('plex_tv_libraries', '[]', 'JSON array of Plex TV show library section IDs', 'plex_config', false),
  ('plex_authentication_enabled', 'true', 'Enable Plex-based user authentication', 'plex_config', false),
  ('plex_reverse_check_enabled', 'true', 'Enable reverse checking to detect when movies are removed from Plex', 'plex_config', false),
  ('plex_availability_batch_size', '10', 'Number of movies to check in each batch during Plex availability scan', 'plex_config', false),
  ('plex_check_delay_ms', '1000', 'Delay in milliseconds between individual Plex availability checks', 'plex_config', false),
  ('plex_availability_timeout_ms', '30000', 'Timeout in milliseconds for individual Plex availability API calls', 'plex_config', false),

  -- Feature Flags
  ('feature_tv_shows_enabled', 'true', 'Enable TV show requests feature', 'feature_flags', false),
  ('feature_torrent_search_enabled', 'true', 'Enable torrent search functionality', 'feature_flags', false),
  ('feature_push_notifications_enabled', 'true', 'Enable push notifications feature', 'feature_flags', false),
  ('feature_related_movies_enabled', 'true', 'Enable related movies suggestions', 'feature_flags', false),
  ('feature_streaming_integration_enabled', 'true', 'Enable streaming service integration', 'feature_flags', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
  -- Torrent Configuration
  ('jackett_url', 'http://plex-request-jackett:9117', 'Jackett server URL for torrent search', 'torrent_config', false),
  ('jackett_api_key', '', 'Jackett API key for torrent indexer access', 'torrent_config', true),
  ('jackett_timeout', '10000', 'Timeout for Jackett API requests in milliseconds', 'torrent_config', false),
  ('torrent_trackers_configured', '', 'Comma-separated list of configured private trackers', 'torrent_config', false),
  ('torrent_availability_enabled', 'true', 'Enable automatic torrent availability checking', 'torrent_config', false),
  ('torrent_exclude_cam', 'true', 'Exclude CAM quality torrents from availability checks', 'torrent_config', false),
  ('torrent_exclude_ts', 'true', 'Exclude TS quality torrents from availability checks', 'torrent_config', false),
  ('torrent_exclude_tc', 'true', 'Exclude TC quality torrents from availability checks', 'torrent_config', false),

  -- Email Configuration
  ('email_notifications_enabled', 'true', 'Enable email notifications for movie requests', 'email_config', false),
  ('email_notify_user_on_request', 'true', 'Send acknowledgment email to user when they request a movie', 'email_config', false),
  ('email_notify_user_on_available', 'true', 'Send notification email to user when their requested movie becomes available', 'email_config', false),
  ('email_notify_admin_on_request', 'true', 'Send notification email to admins when a new movie is requested', 'email_config', false),
  ('email_app_url', 'http://localhost:3000', 'Application URL for links in emails', 'email_config', false),
  ('email_delivery_user_request', 'immediate', 'Delivery method for user request acknowledgment emails', 'email_config', false),
  ('email_delivery_admin_request', 'immediate', 'Delivery method for admin new request notification emails', 'email_config', false),
  ('email_delivery_movie_available', 'queued', 'Delivery method for movie available notification emails', 'email_config', false),

  -- External APIs
  ('trakt_client_id', '', 'Trakt.tv client ID for streaming service integration', 'external_apis', true),
  ('trakt_client_secret', '', 'Trakt.tv client secret for API access', 'external_apis', true),

  -- Put.io Configuration
  ('putio_oauth_token', '', 'Put.io OAuth token for download integration', 'putio_config', true),
  ('putio_enabled', 'false', 'Enable Put.io integration for downloading', 'putio_config', false),

  -- Content Filtering
  ('content_filter_enabled', 'false', 'Enable content filtering based on ratings', 'content_filtering', false),
  ('content_filter_max_rating', 'R', 'Maximum allowed movie rating (G, PG, PG-13, R, NC-17)', 'content_filtering', false),
  ('content_filter_genres_blocked', '', 'Comma-separated list of blocked genres', 'content_filtering', false),

  -- Section Configuration
  ('section_popular_enabled', 'true', 'Enable Popular Movies section on homepage', 'section_config', false),
  ('section_trending_enabled', 'true', 'Enable Trending Movies section on homepage', 'section_config', false),
  ('section_recent_enabled', 'true', 'Enable Recently Added section on homepage', 'section_config', false),
  ('section_theaters_enabled', 'true', 'Enable In Theaters section on homepage', 'section_config', false),
  ('section_streaming_enabled', 'true', 'Enable Streaming section on homepage', 'section_config', false),
  ('section_ready_download_enabled', 'true', 'Enable Ready for Download section', 'section_config', false),
  ('section_tv_pending_enabled', 'true', 'Enable TV Pending Approvals section', 'section_config', false),

  -- Homepage Section Management
  ('homepage_section_order', '["pending-approvals", "ready-for-download", "user-requests", "featured-movies", "in-theaters", "streaming", "recently-added", "request-stats"]', 'Order of sections on the homepage', 'section_config', false),
  ('section_title_pending_approvals', 'Pending Approvals', 'Title for pending approvals section', 'section_config', false),
  ('section_title_ready_for_download', 'Ready for Download', 'Title for ready for download section', 'section_config', false),
  ('section_title_user_requests', 'Your Requests', 'Title for user requests section', 'section_config', false),
  ('section_title_featured_movies', 'Featured Movies', 'Title for featured movies section', 'section_config', false),
  ('section_title_in_theaters', 'In Theaters', 'Title for in theaters section', 'section_config', false),
  ('section_title_streaming', 'Popular on Streaming', 'Title for streaming section', 'section_config', false),
  ('section_title_recently_added', 'Recently Added', 'Title for recently added section', 'section_config', false),
  ('section_title_request_stats', 'Request Statistics', 'Title for request statistics section', 'section_config', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
  -- Curated Lists
  ('curated_lists_enabled', 'true', 'Enable curated movie lists feature', 'curated_lists', false),
  ('curated_lists_auto_sync', 'true', 'Automatically sync curated lists with external sources', 'curated_lists', false),
  ('curated_lists_sync_interval_hours', '24', 'Hours between automatic curated list syncs', 'curated_lists', false),
  ('curated_lists_max_per_user', '10', 'Maximum number of curated lists per user', 'curated_lists', false),

  -- System Settings
  ('scheduler_enabled', 'false', 'Enable background scheduler service', 'system', false),
  ('scheduler_interval_minutes', '60', 'Background scheduler interval in minutes', 'system', false),
  ('availability_service_enabled', 'false', 'Enable automatic availability checking service', 'system', false),
  ('availability_check_interval_hours', '6', 'Hours between availability checks', 'system', false),

  -- Cache Configuration
  ('cache_settings_minutes', '5', 'Settings cache duration in minutes', 'cache_config', false),
  ('cache_tmdb_duration_hours', '24', 'Hours to cache TMDB API responses', 'cache_config', false),
  ('cache_plex_duration_minutes', '30', 'Minutes to cache Plex API responses', 'cache_config', false),
  ('cache_jackett_duration_minutes', '15', 'Minutes to cache Jackett search results', 'cache_config', false),

  -- Workflow Configuration
  ('availability_check_enabled', 'true', 'Enable automatic movie availability checking', 'workflow_config', false),
  ('availability_check_interval_minutes', '360', 'Minutes between availability checks', 'workflow_config', false),
  ('availability_notification_enabled', 'true', 'Send notifications when movies become available', 'workflow_config', false),
  ('workflow_auto_approve_enabled', 'false', 'Automatically approve requests for available content', 'workflow_config', false),

  -- Audit Configuration
  ('audit_logging_enabled', 'true', 'Enable user activity audit logging', 'audit_config', false),
  ('audit_track_ip_addresses', 'true', 'Track IP addresses in audit logs', 'audit_config', false),
  ('audit_data_retention_days', '365', 'Days to retain audit log data', 'audit_config', false)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
  -- Push Notification Core Settings
  ('push_vapid_public_key', '', 'VAPID public key for push notifications', 'push', true),
  ('push_vapid_private_key', '', 'VAPID private key for push notifications', 'push', true),
  ('push_vapid_subject', 'mailto:admin@plexrequest.app', 'VAPID subject for push notifications', 'push', false),
  ('push_notifications_enabled', 'true', 'Enable push notifications for users', 'push', false),
  ('push_notification_user_request', 'true', 'Send push notification when user submits request', 'push', false),
  ('push_notification_admin_request', 'true', 'Send push notification to admins for new requests', 'push', false),
  ('push_notification_movie_available', 'true', 'Send push notification when requested movie becomes available', 'push', false),
  ('push_notification_torrent_available', 'true', 'Send push notification when torrent becomes available', 'push', false),

  -- Push Notification VAPID Subjects (Per-type)
  ('push_vapid_subject_user_ack', 'mailto:admin@plexrequest.app', 'VAPID subject for user request acknowledgment notifications', 'push', false),
  ('push_vapid_subject_admin_request', 'mailto:admin@plexrequest.app', 'VAPID subject for admin new request notifications', 'push', false),
  ('push_vapid_subject_movie_available', 'mailto:plex@plexrequest.app', 'VAPID subject for movie available notifications', 'push', false),
  ('push_vapid_subject_torrent_available', 'mailto:downloads@plexrequest.app', 'VAPID subject for torrent available notifications', 'push', false),

  -- Push Notification Content Templates
  ('push_template_request_ack_title', '🎬 Request Received', 'Title for user request acknowledgment notifications', 'push', false),
  ('push_template_request_ack_body', 'Your request for "{movieTitle}" has been received!', 'Body text for user request acknowledgment notifications', 'push', false),
  ('push_template_request_ack_url', '/plex/movie/{requestId}', 'URL for user request acknowledgment notifications', 'push', false),
  ('push_template_admin_request_title', '🔔 New Movie Request', 'Title for admin new request notifications', 'push', false),
  ('push_template_admin_request_body', '"{movieTitle}" requested by {requesterName}', 'Body text for admin new request notifications', 'push', false),
  ('push_template_admin_request_url', '/plex/movie/{requestId}', 'URL for admin new request notifications', 'push', false),
  ('push_template_movie_available_title', '🎉 Movie Available!', 'Title for movie available notifications', 'push', false),
  ('push_template_movie_available_body', '"{movieTitle}" is now ready to watch on Plex!', 'Body text for movie available notifications', 'push', false),
  ('push_template_movie_available_url', '/plex/movie/{requestId}', 'URL for movie available notifications', 'push', false),
  ('push_template_torrent_available_title', '🎯 Admin: Torrents Available', 'Title for admin torrent available notifications', 'push', false),
  ('push_template_torrent_available_body', '{torrentCount} torrent(s) found for "{movieTitle}"', 'Body text for admin torrent available notifications', 'push', false),
  ('push_template_torrent_available_url', '/plex/movie/{requestId}', 'URL for admin torrent available notifications', 'push', false),

  -- Push Notification Advanced Settings
  ('push_subscription_expiry_days', '30', 'Number of days after which push subscriptions are considered expired', 'push', false),
  ('push_auto_cleanup_enabled', 'false', 'Automatically remove expired push subscriptions', 'push', false),
  ('push_auto_cleanup_interval_hours', '24', 'Hours between automatic cleanup of expired subscriptions', 'push', false),
  ('push_default_icon_url', '/plex/images/plex-request-icon-192.png', 'Default icon URL for push notifications', 'push', false),
  ('push_default_badge_url', '/plex/images/plex-request-badge-72.png', 'Default badge URL for push notifications', 'push', false),
  ('push_app_name', 'Plex Request', 'Application name shown in push notifications', 'push', false),
  ('push_require_interaction_admin', 'true', 'Require user interaction for admin notifications', 'push', false),
  ('push_require_interaction_user', 'false', 'Require user interaction for user notifications', 'push', false),
  ('push_enable_vibration', 'true', 'Enable vibration for push notifications', 'push', false),
  ('push_vibration_pattern', '200,100,200', 'Vibration pattern in milliseconds (comma-separated)', 'push', false),
  ('push_enable_sound', 'true', 'Enable sound for push notifications', 'push', false)
ON CONFLICT (key) DO NOTHING;