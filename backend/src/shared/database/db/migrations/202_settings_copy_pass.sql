-- Migration: 202_settings_copy_pass
--
-- Copy pass over the help text shown under each settings field. Many
-- descriptions repeated their label ("SMTP authentication username"), were out
-- of date ("for links in emails"), or explained units the label already shows.
-- Only descriptions change. Values are untouched.

UPDATE settings AS s
SET description = d.description, updated_at = CURRENT_TIMESTAMP
FROM (VALUES
  -- General
  ('server_name', 'Shown in emails, the newsletter, the unsubscribe page and the login page.'),
  ('email_app_url', 'The address people use to reach this server. Links in emails and notifications open here.'),
  ('auto_archive_after_hours', 'Counted from when the request becomes available.'),
  -- Plex
  ('plex_server_url', 'Use the local address and port, for example http://192.168.1.100:32400.'),
  ('plex_token', 'In Plex Web, open any title, choose Get Info, then View XML. The token is the X-Plex-Token value at the end of the page address.'),
  ('plex_public_url', 'Where "Watch on Plex" links in emails go. Leave as https://app.plex.tv unless your server has its own public address.'),
  ('plex_availability_batch_size', 'How many requests each check looks up on Plex at a time.'),
  -- Indexer
  ('torrent_categories', 'Jackett category IDs to search, separated by commas. 2000 is movies, 5000 is TV.'),
  ('torrent_exclude_terms', 'Words that rule a release out, separated by commas, for example cam, ts, telesync. Whole words only.'),
  ('torrent_min_seeders', 'Releases with fewer seeders are ignored.'),
  ('jackett_timeout', 'How long to wait for Jackett before giving up on a search.'),
  ('torrent_max_results', 'The most results kept from one search.'),
  -- Release rules
  ('torrent_bulk_concurrent_searches', 'How many searches run at the same time when searching for many requests at once.'),
  ('torrent_bulk_min_score', 'A release must score at least this much (out of 100) to be picked without asking.'),
  ('torrent_movie_min_size_gb', 'Smaller movie files are out of range.'),
  ('torrent_movie_optimal_size_gb', 'Movie files near this size score highest.'),
  ('torrent_movie_max_size_gb', 'Larger movie files are out of range.'),
  ('torrent_episode_min_size_gb', 'Smaller episode files are out of range.'),
  ('torrent_episode_optimal_size_gb', 'Episode files near this size score highest.'),
  ('torrent_episode_max_size_gb', 'Larger episode files are out of range.'),
  ('torrent_season_min_size_gb', 'Smaller season packs are out of range.'),
  ('torrent_season_optimal_size_gb', 'Season packs near this size score highest.'),
  ('torrent_season_max_size_gb', 'Larger season packs are out of range.'),
  ('torrent_size_penalty_factor', 'In soft mode, an out-of-range release keeps this share of its score, from 0 (none) to 1 (all).'),
  ('torrent_tv_check_air_dates', 'Only look for a season pack once every episode in the season has aired.'),
  ('torrent_tv_min_episodes_for_pack', 'Look for a season pack instead of single episodes once someone has asked for this many episodes of one season.'),
  -- Source checks
  ('availability_checker_batch_size', 'How many pending requests each run searches for. More means more load on your indexer.'),
  ('availability_checker_interval_minutes', 'At least 60. More often means more load on your indexer.'),
  -- Download client
  ('putio_download_folder', 'The put.io folder ID to download into. 0 is the top folder.'),
  ('putio_auto_delete_after_download', 'Frees up put.io space once a file has downloaded.'),
  ('putio_timeout', 'How long to wait for put.io before giving up on a request.'),
  ('processor_status_enabled', 'Only mark a request available once the library processor reports the file is in your library, not as soon as put.io finishes.'),
  ('processor_landing_timeout_minutes', 'If the processor never confirms, mark the request available anyway after this long.'),
  -- Collections and playback
  ('curated_lists_enabled', 'Turns the whole Collections feature on or off.'),
  ('curated_lists_per_page', 'How many titles a collection page shows at a time.'),
  ('streaming_default_quality', 'The quality playback starts at. Auto adjusts to the connection.'),
  ('streaming_max_bitrate', 'The highest bitrate Plex will send, in kbps.'),
  -- Content filters
  ('filter_adult_content', 'Hides adult titles from search results.'),
  ('min_foreign_vote_count', 'Non-English movies need at least this many TMDB votes to show in search. 0 shows all.'),
  ('min_foreign_tv_vote_count', 'Non-English shows need at least this many TMDB votes to show on shelves. 0 shows all.'),
  -- Email
  ('email_from_address', 'The address emails come from.'),
  ('email_from_name', 'The name emails come from, for example your server name.'),
  ('smtp_host', NULL),
  ('smtp_port', '587 for TLS, 465 for SSL, 25 for none.'),
  ('smtp_username', NULL),
  ('smtp_secure', 'Encrypt the connection to the SMTP server. Leave on unless your server does not support it.'),
  ('resend_from_email', 'Must be on a domain you have verified in Resend.'),
  ('resend_from_name', 'The name emails come from, for example your server name.'),
  -- Push
  ('push_subscription_expiry_days', NULL),
  -- Storage
  ('nas_movies_path', 'The movies folder as the server sees it.'),
  ('nas_tv_path', 'The TV folder as the server sees it.'),
  ('nas_other_path', 'A folder to count as "Other" in storage totals.'),
  ('nas_total_capacity_gb', 'Used for the capacity bar and usage percentages. Docker cannot read the NAS size, so set it to the real total.'),
  ('nas_storage_check_interval_hours', 'How often to record free space.'),
  ('nas_storage_retention_days', 'How long to keep storage history for the trend chart.'),
  ('deletion_scoring_enabled', 'Score every title so you can see what to delete first when space runs low.'),
  ('deletion_rating_weight', 'How much ratings count, from 0 to 1. Default 0.45.'),
  ('deletion_watch_weight', 'How much watch history counts, from 0 to 1. Default 0.30.'),
  ('deletion_quality_weight', 'How much video quality counts, from 0 to 1. Default 0.20.'),
  ('deletion_list_weight', 'How much being in a collection counts, from 0 to 1. Default 0.05.'),
  ('deletion_request_decay_days', 'A recent request protects a title. The protection fades to nothing over this many days. Default 730 (2 years).'),
  ('deletion_scoring_interval_hours', 'How often scores are recalculated.'),
  -- Cache
  ('cache_movie_data_hours', 'How long movie and TV details from TMDB are kept before being fetched again.'),
  ('cache_settings_minutes', 'How long the server keeps settings in memory before reading them again.'),
  -- Audit log
  ('audit_logging_enabled', 'Records sign-ins, searches, requests and settings changes.'),
  ('audit_data_retention_days', 'Older records are deleted.'),
  ('audit_track_ip_addresses', 'Store the IP address with each record.'),
  -- Advanced
  ('sentry_enabled', NULL),
  ('sentry_backend_dsn', 'From your Sentry project settings, for the server.'),
  ('sentry_frontend_dsn', 'From your Sentry project settings, for the web app.'),
  ('sentry_environment', 'A tag to tell servers apart in Sentry, for example production.'),
  ('sentry_log_level', 'The least serious level that gets sent.'),
  ('sentry_traces_sample_rate', 'Share of requests traced for performance. 0.1 is 10%.'),
  ('sentry_replay_sample_rate', 'Share of normal sessions recorded for replay.'),
  ('sentry_replay_on_error_rate', 'Share of sessions with an error recorded for replay. 1 records them all.')
) AS d(key, description)
WHERE s.key = d.key;
