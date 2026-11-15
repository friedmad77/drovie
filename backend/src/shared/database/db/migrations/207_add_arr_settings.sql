-- Migration: 207_add_arr_settings
-- Created: 2026-11-14
--
-- Connection settings for Radarr and Sonarr (PLX-219). They start empty on
-- every install: Drovie can't guess an address, and an admin fills them in on
-- Settings -> Downloads -> Download client (or through RADARR_URL /
-- RADARR_API_KEY / SONARR_URL / SONARR_API_KEY on first boot).
--
-- Nothing reads these yet beyond the connection test. Choosing Radarr or
-- Sonarr as the download provider arrives with PLX-220.
--
-- Defaults follow what Radarr and Sonarr themselves suggest when you add a
-- title by hand: minimum availability "released", series type "standard",
-- season folders on.

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('radarr_url', '', 'Address of your Radarr server, for example http://radarr:7878.', 'arr_config', false),
  ('radarr_api_key', '', 'In Radarr: Settings, General, Security.', 'arr_config', true),
  ('radarr_quality_profile_id', '', 'Quality profile for movies Drovie adds.', 'arr_config', false),
  ('radarr_root_folder', '', 'Root folder for movies Drovie adds.', 'arr_config', false),
  ('radarr_tags', '', 'Tag ids added to every movie Drovie adds, comma separated.', 'arr_config', false),
  ('radarr_minimum_availability', 'released', 'When Radarr should start looking: announced, inCinemas or released.', 'arr_config', false),
  ('sonarr_url', '', 'Address of your Sonarr server, for example http://sonarr:8989.', 'arr_config', false),
  ('sonarr_api_key', '', 'In Sonarr: Settings, General, Security.', 'arr_config', true),
  ('sonarr_quality_profile_id', '', 'Quality profile for shows Drovie adds.', 'arr_config', false),
  ('sonarr_root_folder', '', 'Root folder for shows Drovie adds.', 'arr_config', false),
  ('sonarr_tags', '', 'Tag ids added to every show Drovie adds, comma separated.', 'arr_config', false),
  ('sonarr_series_type', 'standard', 'Series type for shows Drovie adds: standard, daily or anime.', 'arr_config', false),
  ('sonarr_season_folder', 'true', 'Put each season in its own folder.', 'arr_config', false)
ON CONFLICT (key) DO NOTHING;

-- DOWN migration (rollback)
-- DELETE FROM settings WHERE category = 'arr_config';
