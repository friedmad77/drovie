/**
 * Settings most people never need to touch: performance tuning, timeouts and
 * batch sizes. Pages show them under a closed "Advanced" disclosure.
 */
export const ADVANCED_KEYS = new Set<string>([
  // Plex
  'plex_availability_batch_size',
  // Indexer
  'jackett_timeout',
  'torrent_max_results',
  // Download client
  'putio_timeout',
  'processor_landing_timeout_minutes',
  // Source checks
  'availability_checker_batch_size',
  // Release rules
  'torrent_bulk_concurrent_searches',
  'torrent_size_penalty_factor',
  // Push
  'push_subscription_expiry_days',
  'push_vibration_pattern',
  // Cache
  'cache_settings_minutes',
  // Storage
  'nas_storage_check_interval_hours',
  'nas_storage_retention_days',
  'nas_other_exclude_paths',
  'deletion_scoring_interval_hours',
  // Advanced (Sentry)
  'sentry_traces_sample_rate',
  'sentry_replay_sample_rate',
  'sentry_replay_on_error_rate',
]);

export const isAdvancedSetting = (key: string): boolean => ADVANCED_KEYS.has(key);
