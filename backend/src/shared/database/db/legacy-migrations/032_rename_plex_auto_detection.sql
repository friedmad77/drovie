-- Rename "Plex Auto Detection Enabled" to "Plex Auto Detection"
-- This removes the redundant "Enabled" suffix since it's a boolean toggle

UPDATE public.settings SET 
  key = 'plex_auto_detection'
WHERE key = 'plex_auto_detection_enabled';