-- Migration 146: Improve scheduler and availability checker setting descriptions
-- Makes the purpose of each setting clearer in the admin UI

-- Update Plex Detection Scheduler settings with clearer descriptions
UPDATE settings
SET description = 'Master toggle for the Plex Detection Scheduler. When enabled, automatically scans Plex to detect when requested content becomes available, updates request statuses, archives old requests, and processes email notifications.',
    category = 'scheduler'
WHERE key = 'plex_auto_detection';

UPDATE settings
SET description = 'How often (in minutes) the scheduler checks Plex for newly available content, processes status transitions, and handles email queue. Minimum: 5 minutes.',
    category = 'scheduler'
WHERE key = 'plex_detection_interval_minutes';

UPDATE settings
SET description = 'Hours after a request becomes "available" before it is automatically archived. Set to 0 to disable auto-archiving. Archived requests are hidden from the main view but preserved in the database.',
    category = 'scheduler'
WHERE key = 'auto_archive_after_hours';

-- Update Torrent Availability Checker settings with clearer descriptions
UPDATE settings
SET description = 'Master toggle for the Torrent Availability Checker. When enabled, periodically searches Jackett for torrents matching pending/wanted requests and tracks availability health scores.'
WHERE key = 'availability_checker_enabled';

UPDATE settings
SET description = 'How often (in minutes) to search Jackett for torrent availability on pending requests. Minimum: 60 minutes. Lower values increase Jackett API load.'
WHERE key = 'availability_checker_interval_minutes';

UPDATE settings
SET description = 'Maximum number of requests to check per scheduler cycle. Higher values check more requests but take longer and increase Jackett API load.'
WHERE key = 'availability_checker_batch_size';

-- Ensure all scheduler settings have the correct category for grouping
UPDATE settings SET category = 'scheduler' WHERE key IN (
    'plex_auto_detection',
    'plex_detection_interval_minutes',
    'auto_archive_after_hours'
);

UPDATE settings SET category = 'workflow_config' WHERE key IN (
    'availability_checker_enabled',
    'availability_checker_interval_minutes',
    'availability_checker_batch_size'
);
