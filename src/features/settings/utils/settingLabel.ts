/**
 * Field labels for settings, in sentence case with the unit in brackets.
 *
 * Most labels are derived from the key (`nas_movies_path` → "NAS movies
 * path", `jackett_timeout_ms` → "Jackett timeout (ms)"). Keys whose spelled-out
 * form reads badly get an override.
 */

/** Labels that read better than the key spelled out. */
const LABEL_OVERRIDES: Record<string, string> = {
  // General
  server_name: 'Server name',
  email_app_url: 'Public address',
  auto_archive_after_hours: 'Archive available requests after (hours)',
  // Plex
  plex_server_url: 'Server address',
  plex_token: 'Plex token',
  plex_public_url: 'Link for "Watch on Plex"',
  plex_availability_batch_size: 'Titles checked per batch',
  // Metadata
  tmdb_api_key: 'TMDB API key',
  omdb_api_key: 'OMDb API key',
  fanart_api_key: 'Fanart.tv API key',
  anthropic_api_key: 'Anthropic API key (taste summaries)',
  trakt_client_id: 'Trakt client ID',
  trakt_client_secret: 'Trakt client secret',
  // Indexer
  jackett_url: 'Jackett address',
  jackett_api_key: 'Jackett API key',
  jackett_timeout: 'Search timeout (ms)',
  torrent_min_seeders: 'Minimum seeders',
  torrent_max_results: 'Maximum results per search',
  torrent_exclude_terms: 'Skip releases containing',
  torrent_categories: 'Indexer categories',
  // Download client
  putio_oauth_token: 'put.io OAuth token',
  putio_download_folder: 'put.io download folder',
  putio_timeout: 'put.io timeout (ms)',
  putio_auto_delete_after_download: 'Delete from put.io after download',
  processor_status_enabled: 'Wait for the library processor',
  processor_landing_timeout_minutes: 'Give up waiting after (minutes)',
  // Source checks
  availability_checker_batch_size: 'Requests checked per run',
  availability_checker_interval_minutes: 'Check every (minutes)',
  // Release rules
  torrent_bulk_concurrent_searches: 'Searches at once',
  torrent_bulk_min_score: 'Minimum score to pick automatically',
  torrent_tv_min_episodes_for_pack: 'Episodes needed before using a season pack',
  torrent_tv_check_air_dates: 'Skip episodes that have not aired',
  // Email
  email_from_address: 'From address',
  email_from_name: 'From name',
  smtp_host: 'SMTP server',
  smtp_port: 'SMTP port',
  smtp_username: 'SMTP username',
  smtp_password: 'SMTP password',
  smtp_secure: 'Use TLS/SSL',
  resend_api_key: 'Resend API key',
  resend_from_email: 'Resend from address',
  resend_from_name: 'Resend from name',
  // Push
  push_vapid_subject: 'Contact address for push services',
  push_default_icon_url: 'Notification icon address',
  // Storage
  nas_storage_enabled: 'Track media folder usage',
  nas_movies_path: 'Movies folder',
  nas_tv_path: 'TV folder',
  nas_other_path: 'Other files folder',
  nas_other_exclude_paths: 'Skip these folders in "Other"',
  nas_total_capacity_gb: 'Total capacity (GB)',
  // Cache
  cache_movie_data_hours: 'Keep movie data for (hours)',
  cache_settings_minutes: 'Keep settings in memory for (minutes)',
  // Audit log
  audit_logging_enabled: 'Record user activity',
  audit_track_ip_addresses: 'Record IP addresses',
  audit_data_retention_days: 'Keep records for (days)',
  // Advanced
  sentry_enabled: 'Send errors to Sentry',
  sentry_backend_dsn: 'Server DSN',
  sentry_frontend_dsn: 'Web app DSN',
  sentry_traces_sample_rate: 'Performance sample rate (0 to 1)',
  sentry_replay_sample_rate: 'Session replay sample rate (0 to 1)',
  sentry_replay_on_error_rate: 'Replay rate after an error (0 to 1)',
};

/** Words kept in capitals (or their own spelling) when deriving a label. */
const SPELLINGS: Record<string, string> = {
  api: 'API', url: 'URL', urls: 'URLs', id: 'ID', ids: 'IDs', ip: 'IP', tv: 'TV',
  nas: 'NAS', gb: 'GB', mb: 'MB', tmdb: 'TMDB', omdb: 'OMDb', smtp: 'SMTP',
  dsn: 'DSN', vapid: 'VAPID', ai: 'AI', html: 'HTML', oauth: 'OAuth',
  putio: 'put.io', jackett: 'Jackett', plex: 'Plex', trakt: 'Trakt',
  sentry: 'Sentry', resend: 'Resend', anthropic: 'Anthropic',
};

/** A trailing unit word in a key, and how to show it. */
const UNITS: Record<string, string> = {
  ms: 'ms', seconds: 'seconds', minutes: 'minutes', hours: 'hours', days: 'days',
  gb: 'GB', mb: 'MB', percent: '%',
};

export function settingLabel(key: string): string {
  if (LABEL_OVERRIDES[key]) return LABEL_OVERRIDES[key];

  const words = key.split('_').filter(Boolean);
  let unit: string | undefined;
  if (words.length > 1 && UNITS[words[words.length - 1]]) {
    unit = UNITS[words.pop() as string];
  }

  const label = words
    .map((word, i) => {
      const spelled = SPELLINGS[word];
      if (spelled) return spelled;
      return i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    })
    .join(' ');

  return unit ? `${label} (${unit})` : label;
}
