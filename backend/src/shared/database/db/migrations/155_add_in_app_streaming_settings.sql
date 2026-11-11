-- Migration: Add in-app streaming settings
-- Enables streaming Plex content directly within the app using HLS

-- Add streaming feature settings
INSERT INTO settings (key, value, description, category, is_sensitive)
VALUES
  ('enable_in_app_streaming', 'false', 'Enable in-app Plex streaming instead of opening Plex Web', 'streaming', false),
  ('streaming_default_quality', 'auto', 'Default streaming quality (auto, 1080, 720, 480, 360)', 'streaming', false),
  ('streaming_max_bitrate', '20000', 'Maximum bitrate in kbps for transcoding', 'streaming', false)
ON CONFLICT (key) DO NOTHING;
