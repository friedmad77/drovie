import { pool } from '../../../shared/database/db';
import { defaultAppUrl } from '../../../shared/utils/basePath';
import { createServiceLogger } from '../../../utils/logger';
import { stripTrailingSlashes } from '../../../shared/utils/safeText';

const logger = createServiceLogger('AppBaseUrl');

/** The "Public address" setting: where links and images in emails point. */
export const APP_URL_SETTING_KEY = 'email_app_url';

/** How long a resolved address is reused before the settings row is read again. */
const CACHE_TTL_MS = 60_000;

let cachedSetting = '';
let cachedAt = 0;
let inFlight: Promise<string> | null = null;

/**
 * The saved setting wins; APP_URL is only the fallback for an install where it
 * was never set (decided 2026-11-12: settings beat env, env seeds first boot).
 * Trailing slashes are dropped so callers can append `/path`.
 */
export function resolveAppBaseUrl(settingValue: string | null | undefined): string {
  const fromSetting = (settingValue ?? '').trim();
  const raw = fromSetting || (process.env.APP_URL ?? '').trim() || defaultAppUrl();
  return stripTrailingSlashes(raw);
}

async function load(): Promise<string> {
  try {
    // Reads the row directly rather than through settingsService, which
    // imports this module to invalidate the cache on save.
    const result = await pool.query('SELECT value FROM settings WHERE key = $1', [APP_URL_SETTING_KEY]);
    cachedSetting = String(result.rows[0]?.value ?? '');
  } catch (error) {
    // Keep the last known value: a settings outage must not block an email.
    logger.warn('Could not read email_app_url; using the last known value:', error);
  }
  cachedAt = Date.now();
  return resolveAppBaseUrl(cachedSetting);
}

/** The public address for links in emails. Cached for a minute. */
export async function getAppBaseUrl(): Promise<string> {
  if (Date.now() - cachedAt < CACHE_TTL_MS) return resolveAppBaseUrl(cachedSetting);
  if (!inFlight) {
    inFlight = load().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/**
 * Synchronous read for code that builds templates synchronously. Returns the
 * last resolved address and refreshes in the background when it's stale. Call
 * `getAppBaseUrl()` once at startup so the first email doesn't use the env.
 */
export function getAppBaseUrlSync(): string {
  if (Date.now() - cachedAt >= CACHE_TTL_MS && !inFlight) {
    void getAppBaseUrl();
  }
  return resolveAppBaseUrl(cachedSetting);
}

/** Drop the cache so the next read sees a just-saved value. */
export function invalidateAppBaseUrl(): void {
  cachedAt = 0;
}

/** Test hook: reset module state between tests. */
export function __resetAppBaseUrlForTests(): void {
  cachedSetting = '';
  cachedAt = 0;
  inFlight = null;
}
