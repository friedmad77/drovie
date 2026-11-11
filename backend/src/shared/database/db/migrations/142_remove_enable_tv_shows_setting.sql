-- Migration: Remove enable_tv_shows feature flag
-- This setting is no longer needed - TV shows are always enabled

-- Delete the enable_tv_shows setting from the database
DELETE FROM settings WHERE key = 'enable_tv_shows';

-- Also remove the duplicate key if it exists (from legacy migrations)
DELETE FROM settings WHERE key = 'feature_tv_shows_enabled';
