-- Hide advanced Plex availability settings from main UI
-- These settings will use sensible defaults but remain configurable via direct database access if needed

-- Add hidden flag to advanced settings
UPDATE public.settings SET description = description || ' (Advanced - hidden from UI)' 
WHERE key IN (
    'plex_availability_batch_size',
    'plex_check_delay_ms', 
    'plex_availability_timeout_ms'
);