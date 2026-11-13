-- Migration: 201_inline_settings_help
--
-- Settings pages used to end with "Configuration Tips" / "Setup Guide" panels.
-- What was still true and useful moves into the help text under the field it
-- is about; the panels themselves are removed in the frontend. Only
-- descriptions change. Values are untouched.

UPDATE settings AS s
SET description = d.description, updated_at = CURRENT_TIMESTAMP
FROM (VALUES
  -- Metadata
  ('tmdb_api_key', 'Required. Powers search and all movie and TV details. Get a free key at themoviedb.org/settings/api.'),
  ('omdb_api_key', 'Optional. Adds Rotten Tomatoes scores. Get a key at omdbapi.com/apikey.aspx.'),
  ('trakt_client_id', 'Optional. Needed for Collections and related TV shows. Create an app at trakt.tv/oauth/applications.'),
  ('trakt_client_secret', 'From the same Trakt app as the client ID.'),
  ('fanart_api_key', 'Optional. Adds logos and artwork for titles that aren''t in Plex. Get a free key at fanart.tv/get-an-api-key.'),
  -- Email
  ('resend_api_key', 'From resend.com/api-keys. Then use Fetch Domains to load your verified sending domains.'),
  ('smtp_password', 'Your SMTP password. For Gmail, use an app password, not your account password.'),
  -- Indexer
  ('jackett_url', 'Address of your Jackett server, for example http://jackett:9117.'),
  ('jackett_api_key', 'Shown at the top right of the Jackett dashboard. Add your indexers in Jackett itself.'),
  -- Download client
  ('putio_oauth_token', 'Create an app at app.put.io/oauth and copy its OAuth token.'),
  -- Playback
  ('enable_in_app_streaming', 'When on, Play streams inside the app and syncs watch progress to Plex. When off, Play opens Plex Web.'),
  -- Automatic source checks
  ('availability_checker_enabled', 'Regularly searches your indexer for pending requests and records how many sources it found, the best quality and seeder health (shown as 0 to 4 bars). Admins are told when a request first has sources.'),
  -- Release rules
  ('torrent_scoring_quality_weight', 'Resolution: 4K, then 1080p, 720p, 480p.'),
  ('torrent_scoring_encode_weight', 'Encoding at the same resolution: video codec (x265 over x264), audio (TrueHD Atmos, DTS-HD MA, DD), HDR, bit depth and REMUX.'),
  ('torrent_scoring_seeders_weight', 'Well-seeded releases score higher, with diminishing returns.'),
  ('torrent_scoring_size_weight', 'How close the file is to the ideal size for its type.'),
  ('torrent_scoring_source_weight', 'Where the release came from: BluRay, then WEB-DL, WEBRip, HDTV, other.'),
  ('torrent_size_filter_mode', 'For releases outside the size ranges below: soft lowers their score, strict hides them.')
) AS d(key, description)
WHERE s.key = d.key;

UPDATE settings
SET description = 'Optional. Writes the short summary on each person''s taste profile. Without it the profile still shows, just without the summary. Get a key at console.anthropic.com.',
    updated_at = CURRENT_TIMESTAMP
WHERE key = 'anthropic_api_key';
