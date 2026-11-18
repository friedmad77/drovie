/**
 * Plex sign-in PINs this server has issued, and the client identifier they
 * were issued under (PLX-400).
 *
 * plex.tv scopes a PIN only by its id and the client identifier that created
 * it: anyone who knows both can read the PIN, including the Plex account token
 * once it is claimed. PIN ids are sequential, and every Drovie install used to
 * create its PINs under the same public identifier (`plex-request-app`), while
 * `GET /api/auth/plex/pin/:pinId` relayed any PIN's token to any caller. That
 * let a stranger collect the Plex token of whoever was signing in to any
 * Drovie server.
 *
 * Two changes close it, for clients that opt in to the v2 flow:
 *  - each install creates PINs under its own random identifier, stored in
 *    settings, so its PINs cannot be read with a public constant;
 *  - each PIN is issued with a one-time poll secret, and the poll only answers
 *    the caller holding it.
 *
 * Clients that don't opt in (iOS builds from before PLX-400) keep the legacy
 * identifier, because the identifier in the app.plex.tv URL must match the one
 * the PIN was created with, and those builds hardcode it. Their PINs are still
 * registered, so the poll no longer relays a PIN this server never issued.
 */

import crypto from 'crypto';
import { pool } from '../../../shared/database/db';

export const LEGACY_PLEX_CLIENT_ID = 'plex-request-app';
const CLIENT_ID_SETTING = 'plex_client_identifier';

/** plex.tv expires PINs well inside this; it bounds memory if it doesn't. */
const PIN_TTL_MS = 30 * 60 * 1000;
/** PIN creation is unauthenticated, so the registry is capped. */
const MAX_PINS = 5000;

interface IssuedPin {
  clientIdentifier: string;
  /** sha256 of the poll secret; null for a legacy PIN. */
  secretDigest: Buffer | null;
  expiresAt: number;
}

const issued = new Map<string, IssuedPin>();
let cachedClientId: string | null = null;

function digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/**
 * This install's Plex client identifier. `PLEX_CLIENT_IDENTIFIER` wins when
 * set; otherwise one is generated on first use and kept in settings so it
 * survives restarts. The insert is `ON CONFLICT DO NOTHING` followed by a
 * re-read, so two first requests racing agree on one value.
 */
export async function getInstallPlexClientId(): Promise<string> {
  const override = process.env.PLEX_CLIENT_IDENTIFIER?.trim();
  if (override) return override;
  if (cachedClientId) return cachedClientId;

  const existing = await pool.query('SELECT value FROM settings WHERE key = $1', [CLIENT_ID_SETTING]);
  let value: string | undefined = existing.rows[0]?.value?.trim() || undefined;
  if (!value) {
    await pool.query(
      `INSERT INTO settings (key, value, description, category, is_sensitive)
       VALUES ($1, $2, $3, 'system', true)
       ON CONFLICT (key) DO NOTHING`,
      [
        CLIENT_ID_SETTING,
        `drovie-${crypto.randomUUID()}`,
        'Identifier this server uses with plex.tv for Plex sign-in. Generated automatically; changing it signs nobody out.',
      ],
    );
    const reread = await pool.query('SELECT value FROM settings WHERE key = $1', [CLIENT_ID_SETTING]);
    value = reread.rows[0]?.value?.trim() || undefined;
  }
  if (!value) throw new Error('Could not establish a Plex client identifier');
  cachedClientId = value;
  return value;
}

function prune(now: number): void {
  for (const [id, pin] of issued) {
    if (pin.expiresAt <= now) issued.delete(id);
  }
  // Map iterates in insertion order, so the first keys are the oldest.
  while (issued.size >= MAX_PINS) {
    const oldest = issued.keys().next().value;
    if (oldest === undefined) break;
    issued.delete(oldest);
  }
}

/**
 * Record a PIN this server created. Returns the poll secret to hand to the
 * client, or null for a legacy PIN.
 */
export function registerPin(pinId: string, clientIdentifier: string, withSecret: boolean, now = Date.now()): string | null {
  prune(now);
  const secret = withSecret ? crypto.randomBytes(32).toString('base64url') : null;
  issued.set(pinId, {
    clientIdentifier,
    secretDigest: secret ? digest(secret) : null,
    expiresAt: now + PIN_TTL_MS,
  });
  return secret;
}

/**
 * The client identifier to poll plex.tv with, or null when this caller may
 * not read the PIN: one this server didn't issue (or that has expired), or a
 * v2 PIN polled without its secret.
 */
export function authorizePoll(pinId: string, presentedSecret: string | undefined, now = Date.now()): string | null {
  const pin = issued.get(pinId);
  if (!pin || pin.expiresAt <= now) return null;
  if (pin.secretDigest) {
    if (!presentedSecret) return null;
    if (!crypto.timingSafeEqual(pin.secretDigest, digest(presentedSecret))) return null;
  }
  return pin.clientIdentifier;
}

/** Tests only. */
export function __resetPinRegistryForTests(): void {
  issued.clear();
  cachedClientId = null;
}
