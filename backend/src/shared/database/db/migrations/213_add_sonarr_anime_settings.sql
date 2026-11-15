-- Migration: 213_add_sonarr_anime_settings
-- Created: 2026-11-14
--
-- Anime in Sonarr (PLX-221). When a show Drovie adds to Sonarr is anime
-- (TMDB: Animation and Japanese original language, or TVDB's "Anime" genre in
-- Sonarr's lookup), it is added as series type "anime" so Sonarr searches by
-- absolute episode number, optionally with its own quality profile and root
-- folder. Empty profile and folder mean "same as other shows".

-- UP migration
INSERT INTO settings (key, value, description, category, is_sensitive) VALUES
  ('sonarr_anime_enabled', 'true', 'Add anime shows to Sonarr as series type anime.', 'arr_config', false),
  ('sonarr_anime_quality_profile_id', '', 'Quality profile for anime shows. Empty uses the regular profile.', 'arr_config', false),
  ('sonarr_anime_root_folder', '', 'Root folder for anime shows. Empty uses the regular folder.', 'arr_config', false)
ON CONFLICT (key) DO NOTHING;

-- DOWN migration (rollback)
-- DELETE FROM settings WHERE key IN ('sonarr_anime_enabled', 'sonarr_anime_quality_profile_id', 'sonarr_anime_root_folder');
