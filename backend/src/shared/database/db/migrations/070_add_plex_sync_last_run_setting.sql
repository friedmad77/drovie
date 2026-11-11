-- =============================================
-- ADD MISSING PLEX SYNC LAST RUN SETTING
-- =============================================
-- This migration adds the missing plex_sync_last_run setting that the Plex sync service expects

INSERT INTO public.settings (key, value, description, category, is_sensitive) VALUES
  ('plex_sync_last_run', '', 'Timestamp of the last Plex library synchronization run', 'plex_config', false)
ON CONFLICT (key) DO NOTHING;