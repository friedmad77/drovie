import { pool } from '../../../shared/database/db';
import { realKeyOrNull } from '../../../shared/utils/configHelper';
import { createServiceLogger } from '../../../utils/logger';
import { SETUP_COMPLETED_KEY } from './ownerService';

const logger = createServiceLogger('EnvSeed');

/**
 * Environment variables that fill an empty setting on first boot.
 *
 * Decided 2026-11-12: a value saved in Settings wins over the environment,
 * and the environment only seeds first boot. Seeding copies the env value
 * into the settings row so the admin sees it, and can change it, on the
 * settings page instead of wondering where a value came from.
 */
export const ENV_SEEDED_SETTINGS: ReadonlyArray<{ env: string; key: string }> = [
  { env: 'TMDB_API_KEY', key: 'tmdb_api_key' },
  { env: 'OMDB_API_KEY', key: 'omdb_api_key' },
  { env: 'FANART_API_KEY', key: 'fanart_api_key' },
  { env: 'TRAKT_CLIENT_ID', key: 'trakt_client_id' },
  { env: 'TRAKT_CLIENT_SECRET', key: 'trakt_client_secret' },
  { env: 'PLEX_SERVER_URL', key: 'plex_server_url' },
  { env: 'PLEX_TOKEN', key: 'plex_token' },
  { env: 'JACKETT_URL', key: 'jackett_url' },
  { env: 'JACKETT_API_KEY', key: 'jackett_api_key' },
  { env: 'RADARR_URL', key: 'radarr_url' },
  { env: 'RADARR_API_KEY', key: 'radarr_api_key' },
  { env: 'SONARR_URL', key: 'sonarr_url' },
  { env: 'SONARR_API_KEY', key: 'sonarr_api_key' },
  { env: 'APP_URL', key: 'email_app_url' },
];

/**
 * Copies set environment variables into empty settings rows, only while the
 * install is still in first-run setup. Once setup is complete the settings
 * page is the source of truth, so an admin who clears a value doesn't have it
 * come back on the next restart. Only rows that already exist are filled, and
 * placeholders such as `configured_in_database` are ignored.
 *
 * Returns the keys it filled.
 */
export async function seedSettingsFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  const candidates = ENV_SEEDED_SETTINGS
    .map(({ env: name, key }) => ({ key, value: realKeyOrNull(env[name]) }))
    .filter((c): c is { key: string; value: string } => c.value !== null);
  if (candidates.length === 0) return [];

  try {
    const result = await pool.query(
      `UPDATE settings AS s
          SET value = c.value, updated_at = CURRENT_TIMESTAMP
         FROM unnest($1::text[], $2::text[]) AS c(key, value)
        WHERE s.key = c.key
          AND COALESCE(TRIM(s.value), '') = ''
          AND NOT EXISTS (
            SELECT 1 FROM settings WHERE key = $3 AND value = 'true'
          )
        RETURNING s.key`,
      [candidates.map(c => c.key), candidates.map(c => c.value), SETUP_COMPLETED_KEY]
    );
    const filled = result.rows.map((row: { key: string }) => row.key);
    if (filled.length > 0) logger.info(`Filled ${filled.length} setting(s) from the environment: ${filled.join(', ')}`);
    if (filled.includes('jackett_url') || filled.includes('jackett_api_key')) {
      // Torrent search starts off on a fresh install; switch it on once the
      // environment has given Jackett both an address and a key.
      await pool.query(
        `UPDATE settings SET value = 'true', updated_at = CURRENT_TIMESTAMP
          WHERE key = 'enable_torrent_search'
            AND (SELECT COUNT(*) FROM settings
                  WHERE key IN ('jackett_url', 'jackett_api_key')
                    AND COALESCE(TRIM(value), '') <> '') = 2`
      );
    }
    return filled;
  } catch (error) {
    // Seeding is a convenience; the runtime env fallback still covers an empty row.
    logger.warn('Could not seed settings from the environment:', error);
    return [];
  }
}
