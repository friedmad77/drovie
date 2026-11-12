-- Migration: 199_delete_unused_settings
--
-- Settings reorg, part 4 (decided by Dave, 2026-11-12: dead keys are deleted
-- in a migration).
--
-- 1. Delete settings nothing reads. Each key below was checked against
--    backend/src (including the dynamic push_template_${type} and
--    section_title_${id} reads), the web client and PlexDrop, which only reads
--    _sectionConfig from /api/settings/public. Several were still shown in the
--    admin UI without doing anything (push app name, push auto cleanup, Plex
--    check timeout and delay, the TMDB/Plex/Jackett cache durations).
--    The push_template_{admin_request,movie_available,request_ack}_* rows are
--    templates for notification types that were renamed; the live ones are
--    admin_media_request, media_available, media_request_ack and
--    torrent_available. All section_title_* rows are kept: the homepage reads
--    them by section id. The email_notify_* and push_notification_* toggles
--    are unread too but are kept for the admin notification settings, which
--    will wire them up.
--
-- 2. Drop the "(Advanced - hidden from UI)" notes from descriptions. The page
--    now has real Advanced sections.
--
-- 3. Fresh installs only: name outgoing mail "Drovie" instead of
--    "Plex Request App". Existing installs keep whatever they have, using the
--    same setup_completed guard as 198.

DELETE FROM settings WHERE key IN (
  'availability_check_enabled',
  'availability_notification_enabled',
  'availability_service_enabled',
  'cache_jackett_duration_minutes',
  'cache_plex_duration_minutes',
  'cache_tmdb_duration_hours',
  'curated_lists_auto_sync',
  'curated_lists_max_per_user',
  'curated_lists_sync_interval_hours',
  'curated_mixed_lists_enabled',
  'curated_tv_lists_enabled',
  'migration_system_test',
  'plex_authentication_enabled',
  'plex_availability_timeout_ms',
  'plex_check_delay_ms',
  'plex_movie_libraries',
  'plex_server_machine_id',
  'plex_server_name',
  'plex_tv_libraries',
  'plex_tv_library_sections',
  'push_app_name',
  'push_auto_cleanup_enabled',
  'push_auto_cleanup_interval_hours',
  'push_default_badge_url',
  'push_enable_sound',
  'push_template_admin_request_body',
  'push_template_admin_request_title',
  'push_template_admin_request_url',
  'push_template_movie_available_body',
  'push_template_movie_available_title',
  'push_template_movie_available_url',
  'push_template_request_ack_body',
  'push_template_request_ack_title',
  'push_template_request_ack_url',
  'push_vapid_subject_movie_available',
  'putio_webhook_url',
  'scheduler_enabled',
  'scheduler_interval_minutes',
  'section_popular_enabled',
  'section_ready_download_enabled',
  'section_recent_enabled',
  'section_streaming_enabled',
  'section_theaters_enabled',
  'section_trending_enabled',
  'section_tv_pending_enabled',
  'show_in_theaters',
  'show_streaming_movies',
  'torrent_availability_enabled',
  'workflow_auto_approve_enabled'
);

UPDATE settings
SET description = regexp_replace(description, '\s*\((Advanced\s*-\s*)?hidden from UI\)\s*$', '', 'i'),
    updated_at = CURRENT_TIMESTAMP
WHERE description ~* 'hidden from UI\)\s*$';

UPDATE settings
SET value = 'Drovie', updated_at = CURRENT_TIMESTAMP
WHERE key IN ('email_from_name', 'resend_from_name')
  AND value = 'Plex Request App'
  AND NOT EXISTS (
    SELECT 1 FROM settings WHERE key = 'setup_completed' AND value = 'true'
  );
