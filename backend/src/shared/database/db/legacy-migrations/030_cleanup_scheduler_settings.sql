-- Clean up redundant scheduler and plex detection settings
-- This migration consolidates the scheduler settings into the plex section

-- Update the existing plex_auto_detection_enabled to have the correct category and description
UPDATE public.settings SET 
  description = 'Enable automatic Plex detection and status updates',
  category = 'plex_config'
WHERE key = 'plex_auto_detection_enabled';

-- Update scheduler_interval_minutes to the new name and move to plex category
UPDATE public.settings SET 
  key = 'plex_detection_interval_minutes',
  description = 'How often to check for Plex status updates (in minutes)',
  category = 'plex_config'
WHERE key = 'scheduler_interval_minutes';

-- Remove the old scheduler_enabled setting (now using plex_auto_detection_enabled)
DELETE FROM settings WHERE key = 'scheduler_enabled';

-- Remove the unused plex_scan_interval_minutes setting
DELETE FROM settings WHERE key = 'plex_scan_interval_minutes';