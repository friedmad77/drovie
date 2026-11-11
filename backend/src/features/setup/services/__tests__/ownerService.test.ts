/// <reference types="jest" />

/**
 * Owner resolution and the first-sign-in claim (PLX-212, PLX-184).
 *
 * The claim is the one place a stranger can become admin, so it is pinned:
 *  - the env override still wins and never touches the database;
 *  - a recorded owner id decides, and nobody else claims;
 *  - a completed install never claims;
 *  - the claim is a single conditional UPDATE that also refuses when any
 *    admin exists, so two racing first sign-ins cannot both win.
 */

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  }),
}));

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../../../shared/database/db';
import { claimOwnership, matchesOwnerEnv, resolveServerOwner } from '../ownerService';

const query = pool.query as unknown as jest.Mock;

/** Answer settings reads from a map; the claim UPDATE succeeds per `claimWins`. */
function fakeDb(settings: Record<string, string>, claimWins = true) {
  query.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (sql.startsWith('SELECT value FROM settings')) {
      const key = params[0] as string;
      return { rows: key in settings ? [{ value: settings[key] }] : [] };
    }
    if (sql.includes('INSERT INTO settings')) return { rows: [], rowCount: 0 };
    if (sql.includes('UPDATE settings')) return { rows: claimWins ? [{ key: 'plex_owner_id' }] : [], rowCount: claimWins ? 1 : 0 };
    throw new Error(`unexpected query: ${sql}`);
  });
}

const account = { id: 321, email: 'friend@example.com', username: 'friend' };

describe('ownerService', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.PLEX_SERVER_OWNER_EMAIL;
    delete process.env.PLEX_SERVER_OWNER_USERNAME;
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  describe('matchesOwnerEnv', () => {
    it('matches the owner email case-insensitively, from the account or the typed username', () => {
      process.env.PLEX_SERVER_OWNER_EMAIL = 'Owner@Example.com';
      expect(matchesOwnerEnv({ id: 1, email: 'owner@example.COM' })).toBe(true);
      expect(matchesOwnerEnv({ id: 1, email: undefined }, 'OWNER@example.com')).toBe(true);
      expect(matchesOwnerEnv({ id: 1, email: 'friend@example.com', username: 'owner' })).toBe(false);
    });

    it('falls back to the owner username only when no email is set', () => {
      process.env.PLEX_SERVER_OWNER_USERNAME = 'Dave';
      expect(matchesOwnerEnv({ id: 1, username: 'dave' })).toBe(true);
      expect(matchesOwnerEnv({ id: 1, username: 'dave' }, 'someone')).toBe(false);
      expect(matchesOwnerEnv({ id: 1, username: 'someone' }, 'dave')).toBe(true);
    });

    it('matches nobody when neither is set', () => {
      expect(matchesOwnerEnv({ id: 1, email: 'a@b.c', username: 'a' })).toBe(false);
    });
  });

  describe('resolveServerOwner', () => {
    it('trusts the env override without reading the database', async () => {
      process.env.PLEX_SERVER_OWNER_EMAIL = 'friend@example.com';

      await expect(resolveServerOwner(account)).resolves.toEqual({ isOwner: true, claimed: false });
      expect(query).not.toHaveBeenCalled();
    });

    it('matches the recorded owner id and never claims for anyone else', async () => {
      fakeDb({ plex_owner_id: '321', setup_completed: 'false' });
      await expect(resolveServerOwner(account)).resolves.toEqual({ isOwner: true, claimed: false });

      fakeDb({ plex_owner_id: '999', setup_completed: 'false' });
      await expect(resolveServerOwner(account)).resolves.toEqual({ isOwner: false, claimed: false });
      expect(query.mock.calls.some(([sql]) => String(sql).includes('UPDATE'))).toBe(false);
    });

    it('never claims on a completed install', async () => {
      fakeDb({ plex_owner_id: '', setup_completed: 'true' });

      await expect(resolveServerOwner(account)).resolves.toEqual({ isOwner: false, claimed: false });
      expect(query.mock.calls.some(([sql]) => String(sql).includes('UPDATE'))).toBe(false);
    });

    it('lets the first sign-in on a fresh install claim ownership', async () => {
      fakeDb({ plex_owner_id: '', setup_completed: 'false' });

      await expect(resolveServerOwner(account)).resolves.toEqual({ isOwner: true, claimed: true });
    });

    it('reports a lost claim race as not the owner', async () => {
      fakeDb({ plex_owner_id: '', setup_completed: 'false' }, false);

      await expect(resolveServerOwner(account)).resolves.toEqual({ isOwner: false, claimed: false });
    });
  });

  describe('claimOwnership', () => {
    it('guards the write on an empty owner, an unfinished setup and no existing admin, in one statement', async () => {
      fakeDb({});

      await claimOwnership('321');

      const update = query.mock.calls.find(([sql]) => String(sql).includes('UPDATE settings'));
      expect(update).toBeDefined();
      const [sql, params] = update!;
      expect(sql).toContain("COALESCE(value, '') = ''");
      expect(sql).toContain("<> 'true'");
      expect(sql).toContain('NOT EXISTS (SELECT 1 FROM users WHERE is_admin = true)');
      expect(sql).toContain('RETURNING');
      expect(params).toEqual(['321', 'plex_owner_id', 'setup_completed']);
    });
  });
});
