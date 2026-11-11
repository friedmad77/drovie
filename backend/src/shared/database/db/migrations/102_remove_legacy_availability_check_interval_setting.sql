-- Remove legacy availability_check_interval_minutes setting
-- This setting was replaced by availability_checker_interval_minutes and is no longer used

-- Remove the legacy setting that caused duplicate UI display
DELETE FROM settings
WHERE key = 'availability_check_interval_minutes';

-- Also remove the related hours setting that's not actively used
DELETE FROM settings
WHERE key = 'availability_check_interval_hours';