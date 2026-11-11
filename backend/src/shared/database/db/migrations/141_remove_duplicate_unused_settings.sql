-- Migration: Remove duplicate and unused settings
-- Purpose: Clean up settings table by removing duplicates and unused settings identified in audit
-- 
-- Removes:
-- 1. plex_sync_interval_hours (duplicate - keep plex_sync_interval_minutes which is used in code)
-- 2. feature_tv_shows_enabled (duplicate - keep enable_tv_shows which is used in code)
-- 3. feature_torrent_search_enabled (duplicate - keep enable_torrent_search which is used in code)
-- 4. enable_related_movies (duplicate - keep show_related_movies which is used in code)
-- 5. feature_related_movies_enabled (duplicate - keep show_related_movies which is used in code)
-- 6. audit_log_enabled (duplicate - keep audit_logging_enabled which is used in code)
-- 7. audit_log_ip_tracking (duplicate - keep audit_track_ip_addresses which is used in code)
-- 8. audit_log_retention_days (duplicate - keep audit_data_retention_days which is used in code)

-- Remove duplicate/unused settings
DELETE FROM settings 
WHERE key IN (
  'plex_sync_interval_hours',
  'feature_tv_shows_enabled',
  'feature_torrent_search_enabled',
  'enable_related_movies',
  'feature_related_movies_enabled',
  'audit_log_enabled',
  'audit_log_ip_tracking',
  'audit_log_retention_days'
);

-- Log the cleanup
DO $$
BEGIN
  RAISE NOTICE 'Removed 8 duplicate/unused settings from settings table';
  RAISE NOTICE 'Removed: plex_sync_interval_hours, feature_tv_shows_enabled, feature_torrent_search_enabled, enable_related_movies, feature_related_movies_enabled, audit_log_enabled, audit_log_ip_tracking, audit_log_retention_days';
END $$;
