import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('ServerName');

/**
 * Name shown to users in emails, the newsletter and the unsubscribe pages
 * when the admin hasn't set one. Kept in one place so the product rebrand
 * changes a single constant.
 */
export const DEFAULT_SERVER_NAME = 'Plex Request';

export const SERVER_NAME_SETTING_KEY = 'server_name';

/** How long a resolved name is reused before the settings row is read again. */
const CACHE_TTL_MS = 60_000;

let cachedName: string = DEFAULT_SERVER_NAME;
let cachedAt = 0;
let inFlight: Promise<string> | null = null;

export function normalizeServerName(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_SERVER_NAME;
}

async function load(): Promise<string> {
  try {
    // Reads the row directly rather than through settingsService, which
    // imports this module to invalidate the cache on save.
    const result = await pool.query('SELECT value FROM settings WHERE key = $1', [SERVER_NAME_SETTING_KEY]);
    cachedName = normalizeServerName(result.rows[0]?.value);
  } catch (error) {
    // Keep the last known name: a settings outage must not block an email.
    logger.warn('Could not read server_name; using the last known value:', error);
  }
  cachedAt = Date.now();
  return cachedName;
}

/**
 * The admin-configured server name (the `server_name` setting), or
 * DEFAULT_SERVER_NAME when it's blank. Cached for a minute.
 */
export async function getServerName(): Promise<string> {
  if (Date.now() - cachedAt < CACHE_TTL_MS) return cachedName;
  if (!inFlight) {
    inFlight = load().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/**
 * Synchronous read for code that builds templates synchronously. Returns the
 * last resolved name and refreshes in the background when it's stale. Call
 * `getServerName()` once at startup so the first email doesn't use the default.
 */
export function getServerNameSync(): string {
  if (Date.now() - cachedAt >= CACHE_TTL_MS && !inFlight) {
    void getServerName();
  }
  return cachedName;
}

/** Drop the cache so the next read sees a just-saved value. */
export function invalidateServerName(): void {
  cachedAt = 0;
}

/** Test hook: reset module state between tests. */
export function __resetServerNameForTests(): void {
  cachedName = DEFAULT_SERVER_NAME;
  cachedAt = 0;
  inFlight = null;
}
