import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Owner');

export const SETUP_COMPLETED_KEY = 'setup_completed';
export const PLEX_OWNER_ID_KEY = 'plex_owner_id';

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

/**
 * Is this plex.tv account the server owner? The env override, then the
 * recorded owner id. On a fresh install with no owner yet, the first account
 * to ask claims ownership.
 *
 * The owner is admin and skips the server-membership check: before the
 * wizard picks a server there is no server to check membership against.
 */
export async function resolveServerOwner(
  account: OwnerCandidate,
  options: { loginUsername?: string } = {}
): Promise<{ isOwner: boolean; claimed: boolean }> {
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

  const claimed = await claimOwnership(plexId);
  return { isOwner: claimed, claimed };
}

/** Make sure the owner's user row is admin (the upsert never changes is_admin). */
export async function ensureAdmin(userId: number): Promise<void> {
  await pool.query('UPDATE users SET is_admin = true WHERE id = $1 AND is_admin IS DISTINCT FROM true', [userId]);
}
