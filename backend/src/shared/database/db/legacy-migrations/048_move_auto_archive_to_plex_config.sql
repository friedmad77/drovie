-- Move auto_archive_after_hours setting from workflow_config to plex_config category
-- This makes more sense as it's related to Plex server archiving behavior

UPDATE public.settings 
SET 
  category = 'plex_config',
  description = 'Automatically archive available requests after this many hours',
  updated_at = NOW()
WHERE key = 'auto_archive_after_hours';