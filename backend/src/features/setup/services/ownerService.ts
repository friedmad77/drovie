import crypto from 'crypto';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Owner');

export const SETUP_COMPLETED_KEY = 'setup_completed';
export const PLEX_OWNER_ID_KEY = 'plex_owner_id';
export const SETUP_CODE_KEY = 'setup_claim_code';

export interface OwnerCandidate {
  id: number | string;
  email?: string | null;
  username?: string | null;
}

/**
 * Owner match from the PLEX_SERVER_OWNER_EMAIL / _USERNAME env override.
 * Email wins when set. `loginUsername` is what the user typed on the
 * username/password form, which may be their email address.
 */
export function matchesOwnerEnv(account: OwnerCandidate, loginUsername?: string): boolean {
  const ownerEmail = process.env.PLEX_SERVER_OWNER_EMAIL?.trim().toLowerCase();
  const ownerUsername = process.env.PLEX_SERVER_OWNER_USERNAME?.trim().toLowerCase();
  const typed = loginUsername?.toLowerCase();

  if (ownerEmail) {
    return account.email?.toLowerCase() === ownerEmail || typed === ownerEmail;
  }
  if (ownerUsername) {
    return (typed ?? account.username?.toLowerCase()) === ownerUsername;
  }
  return false;
}

async function readSetting(key: string): Promise<string | null> {
  const result = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
  return result.rows[0]?.value ?? null;
}

export async function getOwnerPlexId(): Promise<string | null> {
  const value = (await readSetting(PLEX_OWNER_ID_KEY))?.trim();
  return value ? value : null;
}

export async function isSetupCompleted(): Promise<boolean> {
  return (await readSetting(SETUP_COMPLETED_KEY)) === 'true';
}

/**
 * Record `plexId` as the owner, but only on an unclaimed, unfinished install.
 *
 * One conditional UPDATE does the check and the write, so two first sign-ins
 * racing each other cannot both claim: the loser re-evaluates the WHERE
 * against the winner's row and matches nothing.
 */
export async function claimOwnership(plexId: string): Promise<boolean> {
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, '', 'plex.tv account id of the server owner (claimed on first sign-in)', 'setup', false)
     ON CONFLICT (key) DO NOTHING`,
    [PLEX_OWNER_ID_KEY]
  );

  const result = await pool.query(
    `UPDATE settings
     SET value = $1, updated_at = CURRENT_TIMESTAMP
     WHERE key = $2
       AND COALESCE(value, '') = ''
       AND COALESCE((SELECT value FROM settings WHERE key = $3), 'false') <> 'true'
       AND NOT EXISTS (SELECT 1 FROM users WHERE is_admin = true)
     RETURNING key`,
    [plexId, PLEX_OWNER_ID_KEY, SETUP_COMPLETED_KEY]
  );

  const claimed = (result.rowCount ?? 0) > 0;
  if (claimed) {
    logger.info(`Plex account ${plexId} claimed ownership of this install`);
  }
  return claimed;
}

// ---------------------------------------------------------------------------
// Setup code (PLX-396)
//
// The first sign-in on a fresh install becomes the owner, so on a server that
// is reachable before its owner gets there, a stranger could claim it. A
// one-time code, printed to the container log at boot, proves the person
// claiming can read the server's own logs. It is cleared once the install is
// claimed, and never needed with the PLEX_SERVER_OWNER_* override.

// No 0/O/1/I/L: the code is read off a terminal and typed by hand.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

function generateSetupCode(): string {
  let raw = '';
  for (let i = 0; i < CODE_LENGTH; i++) raw += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** Upper-case and drop spaces and dashes, so "abcd efgh" matches "ABCD-EFGH". */
export function normalizeSetupCode(code: unknown): string {
  return typeof code === 'string' ? code.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
}

function setupCodesMatch(given: unknown, expected: string): boolean {
  const a = Buffer.from(normalizeSetupCode(given));
  const b = Buffer.from(normalizeSetupCode(expected));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function ownerEnvConfigured(): boolean {
  return !!(process.env.PLEX_SERVER_OWNER_EMAIL?.trim() || process.env.PLEX_SERVER_OWNER_USERNAME?.trim());
}

/** Can the first sign-in still claim this install? */
export async function isClaimOpen(): Promise<boolean> {
  if (await getOwnerPlexId()) return false;
  if (await isSetupCompleted()) return false;
  const admins = await pool.query('SELECT 1 FROM users WHERE is_admin = true LIMIT 1');
  return (admins.rowCount ?? 0) === 0;
}

/** Does claiming this install need the setup code? (The env override doesn't.) */
export async function isSetupCodeRequired(): Promise<boolean> {
  return !ownerEnvConfigured() && (await isClaimOpen());
}

/**
 * The current setup code, created on first call while the install is
 * unclaimed; null once it is claimed (or the env override names the owner).
 * Called at boot so the code is in the log before anyone tries to sign in.
 */
export async function ensureSetupCode(): Promise<string | null> {
  if (!(await isSetupCodeRequired())) return null;
  const existing = (await readSetting(SETUP_CODE_KEY))?.trim();
  if (existing) return existing;

  const code = generateSetupCode();
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, $2, 'One-time code that claims a fresh install (printed to the server log)', 'setup', true)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
     WHERE COALESCE(settings.value, '') = ''`,
    [SETUP_CODE_KEY, code]
  );
  // A racing boot may have written first; the stored value is the one that counts.
  return (await readSetting(SETUP_CODE_KEY))?.trim() || code;
}

/** Print the setup code where `docker logs` shows it. */
export async function announceSetupCode(): Promise<void> {
  const code = await ensureSetupCode();
  if (!code) return;
  const line = '='.repeat(60);
  // console, not the logger: this must reach the container log whatever the
  // configured log level, and must never go to Sentry.
  console.log(`\n${line}\n  Drovie setup code: ${code}\n  Enter it when you first sign in to become this server's owner.\n${line}\n`);
}

async function clearSetupCode(): Promise<void> {
  await pool.query(`UPDATE settings SET value = '', updated_at = CURRENT_TIMESTAMP WHERE key = $1`, [SETUP_CODE_KEY]);
}

export type SetupCodeProblem = 'setup_code_required' | 'setup_code_invalid';

export interface OwnerResolution {
  isOwner: boolean;
  claimed: boolean;
  /** Set when this sign-in would claim the install but the code is missing or wrong. */
  setupCodeProblem?: SetupCodeProblem;
}

/** The 403 body a login route sends for a claim refused over the setup code. */
export function setupCodeRefusal(problem: SetupCodeProblem): { error: string; code: SetupCodeProblem } {
  return {
    code: problem,
    error: problem === 'setup_code_required'
      ? 'This server has not been set up yet. Enter the setup code from the server log to claim it.'
      : 'That setup code is not right. Check the server log for the current code.',
  };
}

/**
 * Is this plex.tv account the server owner? The env override, then the
 * recorded owner id. On a fresh install with no owner yet, the first account
 * to sign in with the setup code claims ownership.
 *
 * The owner is admin and skips the server-membership check: before the
 * wizard picks a server there is no server to check membership against.
 */
export async function resolveServerOwner(
  account: OwnerCandidate,
  options: { loginUsername?: string; setupCode?: unknown } = {}
): Promise<OwnerResolution> {
  if (matchesOwnerEnv(account, options.loginUsername)) {
    return { isOwner: true, claimed: false };
  }

  const plexId = String(account.id);
  const ownerId = await getOwnerPlexId();
  if (ownerId) {
    return { isOwner: ownerId === plexId, claimed: false };
  }
  if (await isSetupCompleted()) {
    return { isOwner: false, claimed: false };
  }
  // With the env override set, only the named account is owner; nobody claims.
  if (ownerEnvConfigured()) {
    return { isOwner: false, claimed: false };
  }

  const expected = await ensureSetupCode();
  if (!expected) {
    // An admin already exists (an install from before setup tracking).
    return { isOwner: false, claimed: false };
  }
  if (normalizeSetupCode(options.setupCode) === '') {
    return { isOwner: false, claimed: false, setupCodeProblem: 'setup_code_required' };
  }
  if (!setupCodesMatch(options.setupCode, expected)) {
    logger.warn('A sign-in tried to claim this install with the wrong setup code');
    return { isOwner: false, claimed: false, setupCodeProblem: 'setup_code_invalid' };
  }

  const claimed = await claimOwnership(plexId);
  if (claimed) await clearSetupCode();
  return { isOwner: claimed, claimed };
}

/** Make sure the owner's user row is admin (the upsert never changes is_admin). */
export async function ensureAdmin(userId: number): Promise<void> {
  await pool.query('UPDATE users SET is_admin = true WHERE id = $1 AND is_admin IS DISTINCT FROM true', [userId]);
}
