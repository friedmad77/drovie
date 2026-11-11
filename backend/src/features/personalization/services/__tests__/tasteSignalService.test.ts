/// <reference types="jest" />

// Mock DB + dependent service before any imports of the service-under-test.
// `pool.query` covers the non-transactional paths (getExplicitMarks,
// deleteForTitle, countForUser). `pool.connect` returns a fake client whose
// query routes back to the same mock so test assertions remain simple — used
// by writeBatch's transactional path (BEGIN / DELETE cascade / INSERT / COMMIT).
jest.mock('../../../../shared/database/db', () => {
  const query = jest.fn();
  const release = jest.fn();
  const fakeClient = { query, release };
  return {
    pool: {
      query,
      connect: jest.fn().mockResolvedValue(fakeClient),
    },
  };
});

jest.mock('../plexHistoryWarmupService', () => ({
  __esModule: true,
  default: {
    warm: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../plexTvHistoryWarmupService', () => ({
  __esModule: true,
  default: {
    warm: jest.fn().mockResolvedValue(undefined),
  },
}));

// writeBatch fires a background cache-warm that calls internalGet +
// movieCacheService. Stub both so the warm is a no-op here — its own
// behavior is covered elsewhere.
jest.mock('../../../../shared/utils/internalApi', () => ({
  internalGet: jest.fn().mockResolvedValue(null),
}));

jest.mock('../../../movies/services/movieCacheService', () => ({
  __esModule: true,
  default: {
    apiCacheService: {
      getCachedResponsesBatch: jest.fn().mockResolvedValue(new Map()),
    },
  },
}));

// writeBatch also fires a background taste-summary regen check via
// tasteSummaryService.scheduleBackgroundRegeneration. The check itself
// triggers a pool.query for the signal count which would otherwise interfere
// with this test's call assertions. Stub it out — its behavior is covered
// in tasteSummaryService.test.ts.
jest.mock('../tasteSummaryService', () => ({
  __esModule: true,
  default: {
    scheduleBackgroundRegeneration: jest.fn(),
  },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
  })),
}));

import { pool } from '../../../../shared/database/db';
import plexHistoryWarmupService from '../plexHistoryWarmupService';
import plexTvHistoryWarmupService from '../plexTvHistoryWarmupService';
import tasteSignalService, { TasteSignalService } from '../tasteSignalService';
import { TasteSignal } from '../../types';

const mockedQuery = pool.query as jest.Mock;
const mockedConnect = (pool as unknown as { connect: jest.Mock }).connect;
const mockedWarm = plexHistoryWarmupService.warm as jest.Mock;
const mockedTvWarm = plexTvHistoryWarmupService.warm as jest.Mock;

describe('tasteSignalService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // clearAllMocks wipes implementations too, so re-establish the sticky
    // defaults for warm() and the DB mock. The default DB impl returns
    // rowCount 0 for everything; tests that care about the INSERT result
    // override via `setInsertRowCount`. Cascading DELETE + BEGIN/COMMIT
    // statements in writeBatch fall through to this default.
    mockedWarm.mockResolvedValue(undefined);
    mockedTvWarm.mockResolvedValue(undefined);
    mockedQuery.mockImplementation(async () => ({ rowCount: 0, rows: [] }));
    // pool.connect() returns a transactional client whose query/release route
    // back to the shared mocks. clearAllMocks above wipes the implementation,
    // so re-install it every test.
    mockedConnect.mockResolvedValue({ query: mockedQuery, release: jest.fn() });
  });

  // writeBatch now wraps the cascade + insert in a transaction, so a typical
  // call produces BEGIN, optionally a DELETE for opposing explicit marks,
  // the INSERT itself, then COMMIT. Tests that previously inspected
  // `mockedQuery.mock.calls[0]` directly use these helpers to locate the
  // INSERT specifically, decoupling assertions from call ordering.
  function setInsertRowCount(n: number): void {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (typeof sql === 'string' && /INSERT INTO taste_signals/.test(sql)) {
        return { rowCount: n, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    });
  }

  function getInsertCall(): [string, unknown[]] {
    const call = mockedQuery.mock.calls.find(
      (c: unknown[]) => typeof c[0] === 'string' && /INSERT INTO taste_signals/.test(c[0] as string),
    );
    if (!call) throw new Error('expected an INSERT taste_signals call, found none');
    return [call[0] as string, (call[1] as unknown[]) ?? []];
  }

  function getCascadeDeleteCall(): [string, unknown[]] | undefined {
    const call = mockedQuery.mock.calls.find(
      (c: unknown[]) =>
        typeof c[0] === 'string' &&
        /DELETE FROM taste_signals/.test(c[0] as string) &&
        /source = 'explicit'/.test(c[0] as string) &&
        /\(tmdb_id, media_type, kind\) IN/.test(c[0] as string),
    );
    return call ? [call[0] as string, (call[1] as unknown[]) ?? []] : undefined;
  }

  describe('writeBatch', () => {
    it('returns 0 and skips DB call for empty batch', async () => {
      const accepted = await tasteSignalService.writeBatch(42, []);
      expect(accepted).toBe(0);
      expect(mockedQuery).not.toHaveBeenCalled();
      expect(mockedWarm).not.toHaveBeenCalled();
    });

    it('builds a single multi-row INSERT and triggers warmup', async () => {
      setInsertRowCount(2);

      const signals: TasteSignal[] = [
        { tmdbId: 100, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0 },
        { tmdbId: 200, mediaType: 'movie', kind: 'dislike', source: 'explicit', weight: -1.0 },
      ];
      const accepted = await tasteSignalService.writeBatch(42, signals);

      expect(accepted).toBe(2);

      const [sql, params] = getInsertCall();
      expect(sql).toMatch(/INSERT INTO taste_signals/);
      expect(sql).toMatch(/ON CONFLICT.*DO UPDATE/s);

      // First param is userId, then 6 fields per signal.
      expect(params[0]).toBe(42);
      // tmdbId for first signal
      expect(params[1]).toBe(100);
      // mediaType, kind, source, weight, occurredAt for first signal
      expect(params[2]).toBe('movie');
      expect(params[3]).toBe('like');
      expect(params[4]).toBe('explicit');
      expect(params[5]).toBe(1.0);
      // Second signal starts at index 7
      expect(params[7]).toBe(200);

      expect(mockedWarm).toHaveBeenCalledWith(42);
      expect(mockedTvWarm).toHaveBeenCalledWith(42);
    });

    it('clamps weight to [-1, 1]', async () => {
      setInsertRowCount(2);

      await tasteSignalService.writeBatch(1, [
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 5.0 },
        { tmdbId: 2, mediaType: 'movie', kind: 'dislike', source: 'explicit', weight: -42 },
      ]);

      const [, params] = getInsertCall();
      expect(params[5]).toBe(1);  // clamped from 5.0
      expect(params[11]).toBe(-1); // clamped from -42
    });

    it('defaults occurredAt to now when omitted', async () => {
      setInsertRowCount(1);

      const before = Date.now();
      await tasteSignalService.writeBatch(1, [
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
      ]);

      const [, params] = getInsertCall();
      const occurredAt = new Date(params[6] as string).getTime();
      expect(occurredAt).toBeGreaterThanOrEqual(before);
      expect(occurredAt).toBeLessThanOrEqual(Date.now());
    });

    it('preserves a caller-supplied occurredAt', async () => {
      setInsertRowCount(1);

      const ts = '2026-01-15T12:00:00.000Z';
      await tasteSignalService.writeBatch(1, [
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1, occurredAt: ts },
      ]);

      const [, params] = getInsertCall();
      expect(params[6]).toBe(ts);
    });

    it('does not block the caller if warmup throws', async () => {
      setInsertRowCount(1);
      mockedWarm.mockRejectedValueOnce(new Error('plex unreachable'));

      const accepted = await tasteSignalService.writeBatch(1, [
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
      ]);
      expect(accepted).toBe(1);
    });

    it('accepts person signals and persists media_type=person', async () => {
      setInsertRowCount(1);

      const accepted = await tasteSignalService.writeBatch(42, [
        { tmdbId: 500, mediaType: 'person', kind: 'like', source: 'explicit', weight: 1.0 },
      ]);

      expect(accepted).toBe(1);
      const [, params] = getInsertCall();
      expect(params[2]).toBe('person');
    });

    describe('opposing-mark cascade', () => {
      // The like/dislike mutual-exclusion invariant is enforced at the write
      // boundary: writing an explicit like for (user, tmdb, mediaType) must
      // atomically delete any explicit dislike for the same triple. Before
      // this, the iOS client did the cleanup via a separate fire-and-forget
      // DELETE that could fail silently and leave both rows in the DB —
      // surfacing as both thumbs filled on the next refresh.

      it('issues a cascading DELETE for the opposite explicit kind when writing a like', async () => {
        setInsertRowCount(1);

        await tasteSignalService.writeBatch(42, [
          { tmdbId: 500, mediaType: 'person', kind: 'like', source: 'explicit', weight: 1.0 },
        ]);

        const cascade = getCascadeDeleteCall();
        expect(cascade).toBeDefined();
        const [delSql, delParams] = cascade!;
        expect(delSql).toMatch(/source = 'explicit'/);
        // user_id, then (tmdb_id, mediaType, oppositeKind) tuple values.
        expect(delParams).toEqual([42, 500, 'person', 'dislike']);
      });

      it('issues a cascading DELETE for the opposite explicit kind when writing a dislike', async () => {
        setInsertRowCount(1);

        await tasteSignalService.writeBatch(7, [
          { tmdbId: 99, mediaType: 'movie', kind: 'dislike', source: 'explicit', weight: -1.0 },
        ]);

        const cascade = getCascadeDeleteCall();
        expect(cascade).toBeDefined();
        const [, delParams] = cascade!;
        expect(delParams).toEqual([7, 99, 'movie', 'like']);
      });

      it('does not cascade for implicit signals', async () => {
        setInsertRowCount(1);

        await tasteSignalService.writeBatch(1, [
          { tmdbId: 1, mediaType: 'movie', kind: 'requested', source: 'implicit', weight: 0.6 },
          { tmdbId: 2, mediaType: 'movie', kind: 'watched', source: 'implicit', weight: 0.8 },
        ]);

        expect(getCascadeDeleteCall()).toBeUndefined();
      });

      it('only cascades for the explicit rows in a mixed batch', async () => {
        setInsertRowCount(2);

        await tasteSignalService.writeBatch(1, [
          { tmdbId: 100, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0 },
          { tmdbId: 100, mediaType: 'movie', kind: 'watched', source: 'implicit', weight: 0.8 },
        ]);

        const cascade = getCascadeDeleteCall();
        expect(cascade).toBeDefined();
        const [, delParams] = cascade!;
        // Only one tuple: (100, movie, dislike). userId at idx 0.
        expect(delParams).toEqual([1, 100, 'movie', 'dislike']);
      });

      it('collapses in-batch like+dislike for same (tmdb, mediaType) to the newer, then cascades against its kind', async () => {
        // Possible during a fast Like → Dislike → Like toggle: both kinds end
        // up queued (different conflict keys) and flush together.
        setInsertRowCount(1);

        const earlier = '2026-04-25T10:00:00.000Z';
        const later = '2026-04-26T10:00:00.000Z';
        await tasteSignalService.writeBatch(42, [
          { tmdbId: 500, mediaType: 'person', kind: 'dislike', source: 'explicit', weight: -1.0, occurredAt: earlier },
          { tmdbId: 500, mediaType: 'person', kind: 'like', source: 'explicit', weight: 1.0, occurredAt: later },
        ]);

        const [insertSql, insertParams] = getInsertCall();
        const tupleMatches = insertSql.match(/\(\$1, /g) ?? [];
        expect(tupleMatches.length).toBe(1);
        expect(insertParams).toHaveLength(7);
        expect(insertParams[3]).toBe('like'); // winner is the later occurredAt

        const cascade = getCascadeDeleteCall();
        expect(cascade).toBeDefined();
        const [, delParams] = cascade!;
        // Cascade opposite of the SURVIVING row (like) → delete dislike.
        expect(delParams).toEqual([42, 500, 'person', 'dislike']);
      });

      it('runs cascade and insert inside a transaction', async () => {
        setInsertRowCount(1);

        await tasteSignalService.writeBatch(1, [
          { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0 },
        ]);

        const sqls = mockedQuery.mock.calls
          .map((c: unknown[]) => c[0])
          .filter((s: unknown): s is string => typeof s === 'string');
        expect(sqls).toContain('BEGIN');
        expect(sqls).toContain('COMMIT');
        // BEGIN must come before INSERT; COMMIT after.
        const beginIdx = sqls.indexOf('BEGIN');
        const commitIdx = sqls.indexOf('COMMIT');
        const insertIdx = sqls.findIndex(s => /INSERT INTO taste_signals/.test(s));
        expect(beginIdx).toBeLessThan(insertIdx);
        expect(insertIdx).toBeLessThan(commitIdx);
      });

      it('rolls back and rethrows when the INSERT fails', async () => {
        // The cascade DELETE succeeds (default mock) but the INSERT throws.
        mockedQuery.mockImplementation(async (sql: string) => {
          if (typeof sql === 'string' && /INSERT INTO taste_signals/.test(sql)) {
            throw new Error('insert failed');
          }
          return { rowCount: 0, rows: [] };
        });

        await expect(
          tasteSignalService.writeBatch(1, [
            { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0 },
          ]),
        ).rejects.toThrow('insert failed');

        const sqls = mockedQuery.mock.calls
          .map((c: unknown[]) => c[0])
          .filter((s: unknown): s is string => typeof s === 'string');
        expect(sqls).toContain('ROLLBACK');
        expect(sqls).not.toContain('COMMIT');
      });
    });

    describe('defense-in-depth dedupe', () => {
      // Postgres rejects an INSERT whose VALUES list hits the same
      // ON CONFLICT row twice. writeBatch must collapse such duplicates
      // before building the SQL so a misbehaving client can't crash the
      // whole batch.
      it('collapses two rows sharing the conflict key, keeping the latest occurredAt', async () => {
        setInsertRowCount(1);

        const earlier = '2026-04-25T10:00:00.000Z';
        const later = '2026-04-26T10:00:00.000Z';
        await tasteSignalService.writeBatch(42, [
          { tmdbId: 100, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0, occurredAt: earlier },
          { tmdbId: 100, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0, occurredAt: later },
        ]);

        const [sql, params] = getInsertCall();
        // Single value tuple in the VALUES clause.
        const tupleMatches = sql.match(/\(\$1, /g) ?? [];
        expect(tupleMatches.length).toBe(1);
        // userId + 6 fields for the one surviving row.
        expect(params).toHaveLength(7);
        // Latest occurredAt wins.
        expect(params[6]).toBe(later);
      });

      it('keeps rows that differ in any of tmdbId, mediaType, or source distinct (explicit like+dislike on same id collapses by collision resolution)', async () => {
        setInsertRowCount(4);

        const ts = '2026-04-26T10:00:00.000Z';
        await tasteSignalService.writeBatch(42, [
          { tmdbId: 100, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0, occurredAt: ts },
          // differs in tmdbId
          { tmdbId: 101, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1.0, occurredAt: ts },
          // same (tmdb, mediaType) explicit dislike — collision-resolved
          // away (tie on occurredAt → later-listed wins → dislike replaces
          // like in the output).
          { tmdbId: 100, mediaType: 'movie', kind: 'dislike', source: 'explicit', weight: -1.0, occurredAt: ts },
          // differs in source — implicit signals don't participate in the
          // explicit-mark collision check.
          { tmdbId: 100, mediaType: 'movie', kind: 'like', source: 'implicit', weight: 0.5, occurredAt: ts },
          // differs in mediaType
          { tmdbId: 100, mediaType: 'tv', kind: 'like', source: 'explicit', weight: 1.0, occurredAt: ts },
        ]);

        const [sql, params] = getInsertCall();
        const tupleMatches = sql.match(/\(\$1, /g) ?? [];
        // 5 input rows → 4 after collision resolution merges the explicit
        // like+dislike for (100, movie).
        expect(tupleMatches.length).toBe(4);
        expect(params).toHaveLength(1 + 6 * 4);
      });
    });
  });

  describe('resolveExplicitMarkCollisions', () => {
    // The in-batch arbiter for the like/dislike invariant. Within a single
    // write batch a (tmdb, mediaType) can't legally hold both explicit
    // marks; this helper picks the later-occurredAt winner.
    it('keeps the later explicit mark when both kinds collide on (tmdb, mediaType)', () => {
      const earlier = '2026-04-25T10:00:00.000Z';
      const later = '2026-04-26T10:00:00.000Z';
      const result = TasteSignalService.resolveExplicitMarkCollisions([
        { tmdbId: 1, mediaType: 'person', kind: 'like', source: 'explicit', weight: 1, occurredAt: earlier },
        { tmdbId: 1, mediaType: 'person', kind: 'dislike', source: 'explicit', weight: -1, occurredAt: later },
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].kind).toBe('dislike');
      expect(result[0].occurredAt).toBe(later);
    });

    it('leaves single-kind explicit marks alone', () => {
      const ts = '2026-04-26T10:00:00.000Z';
      const result = TasteSignalService.resolveExplicitMarkCollisions([
        { tmdbId: 1, mediaType: 'person', kind: 'like', source: 'explicit', weight: 1, occurredAt: ts },
        { tmdbId: 2, mediaType: 'movie', kind: 'dislike', source: 'explicit', weight: -1, occurredAt: ts },
      ]);
      expect(result).toHaveLength(2);
    });

    it('treats different mediaType as different keys', () => {
      const ts = '2026-04-26T10:00:00.000Z';
      const result = TasteSignalService.resolveExplicitMarkCollisions([
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1, occurredAt: ts },
        { tmdbId: 1, mediaType: 'tv', kind: 'dislike', source: 'explicit', weight: -1, occurredAt: ts },
      ]);
      expect(result).toHaveLength(2);
    });

    it('passes through implicit signals untouched, even when a same-id explicit collision exists', () => {
      const earlier = '2026-04-25T10:00:00.000Z';
      const later = '2026-04-26T10:00:00.000Z';
      const result = TasteSignalService.resolveExplicitMarkCollisions([
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1, occurredAt: earlier },
        { tmdbId: 1, mediaType: 'movie', kind: 'dislike', source: 'explicit', weight: -1, occurredAt: later },
        // Implicit signals for the same id must not be filtered.
        { tmdbId: 1, mediaType: 'movie', kind: 'watched', source: 'implicit', weight: 0.8 },
        { tmdbId: 1, mediaType: 'movie', kind: 'requested', source: 'implicit', weight: 0.6 },
      ]);
      expect(result).toHaveLength(3); // dislike winner + 2 implicit
      expect(result.filter(s => s.source === 'implicit')).toHaveLength(2);
      expect(result.find(s => s.source === 'explicit')?.kind).toBe('dislike');
    });

    it('on tied occurredAt, keeps the later-listed explicit row', () => {
      const ts = '2026-04-26T10:00:00.000Z';
      const result = TasteSignalService.resolveExplicitMarkCollisions([
        { tmdbId: 1, mediaType: 'person', kind: 'like', source: 'explicit', weight: 1, occurredAt: ts },
        { tmdbId: 1, mediaType: 'person', kind: 'dislike', source: 'explicit', weight: -1, occurredAt: ts },
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].kind).toBe('dislike');
    });
  });

  describe('dedupeByConflictKey', () => {
    // Pure helper coverage — exercises ordering and timestamp handling
    // without going through the full writeBatch path.
    it('collapses duplicates and picks the latest occurredAt', () => {
      const result = TasteSignalService.dedupeByConflictKey([
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1, occurredAt: '2026-04-25T10:00:00.000Z' },
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1, occurredAt: '2026-04-26T10:00:00.000Z' },
      ]);
      expect(result).toHaveLength(1);
      expect(result[0].occurredAt).toBe('2026-04-26T10:00:00.000Z');
    });

    it('preserves order of first appearance', () => {
      const result = TasteSignalService.dedupeByConflictKey([
        { tmdbId: 3, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
        { tmdbId: 2, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
      ]);
      expect(result.map(s => s.tmdbId)).toEqual([3, 1, 2]);
    });

    it('treats rows differing in any conflict-key field as distinct', () => {
      const result = TasteSignalService.dedupeByConflictKey([
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
        { tmdbId: 2, mediaType: 'movie', kind: 'like', source: 'explicit', weight: 1 },
        { tmdbId: 1, mediaType: 'tv', kind: 'like', source: 'explicit', weight: 1 },
        { tmdbId: 1, mediaType: 'movie', kind: 'dislike', source: 'explicit', weight: -1 },
        { tmdbId: 1, mediaType: 'movie', kind: 'like', source: 'implicit', weight: 0.5 },
      ]);
      expect(result).toHaveLength(5);
    });
  });

  describe('deleteForTitle', () => {
    it('issues a scoped DELETE and returns rowCount', async () => {
      mockedQuery.mockResolvedValueOnce({ rowCount: 3 });

      const deleted = await tasteSignalService.deleteForTitle(7, 550, 'movie');
      expect(deleted).toBe(3);

      const [sql, params] = mockedQuery.mock.calls[0];
      expect(sql).toMatch(/DELETE FROM taste_signals/);
      expect(sql).toMatch(/user_id = \$1.*tmdb_id = \$2.*media_type = \$3/s);
      expect(params).toEqual([7, 550, 'movie']);
    });

    it('returns 0 when the row count is null', async () => {
      mockedQuery.mockResolvedValueOnce({ rowCount: null });
      const deleted = await tasteSignalService.deleteForTitle(7, 550, 'movie');
      expect(deleted).toBe(0);
    });

    it('adds AND kind = $4 when kind is provided (granular delete)', async () => {
      mockedQuery.mockResolvedValueOnce({ rowCount: 1 });

      const deleted = await tasteSignalService.deleteForTitle(7, 550, 'movie', 'dislike');
      expect(deleted).toBe(1);

      const [sql, params] = mockedQuery.mock.calls[0];
      expect(sql).toMatch(/AND kind = \$4/);
      expect(params).toEqual([7, 550, 'movie', 'dislike']);
    });

    it('omits the kind clause entirely when kind is undefined', async () => {
      mockedQuery.mockResolvedValueOnce({ rowCount: 3 });

      await tasteSignalService.deleteForTitle(7, 550, 'movie');
      const [sql, params] = mockedQuery.mock.calls[0];
      expect(sql).not.toMatch(/AND kind/);
      expect(params).toEqual([7, 550, 'movie']);
    });
  });

  describe('countForUser', () => {
    it('returns the count from SELECT COUNT(*)', async () => {
      mockedQuery.mockResolvedValueOnce({ rows: [{ n: 12 }] });
      const count = await tasteSignalService.countForUser(42);
      expect(count).toBe(12);
    });

    it('returns 0 when no rows', async () => {
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      const count = await tasteSignalService.countForUser(42);
      expect(count).toBe(0);
    });
  });

  describe('getExplicitMarks', () => {
    it('partitions rows into likedTmdbIds / dislikedTmdbIds and does not heal when no overlap', async () => {
      mockedQuery.mockResolvedValueOnce({
        rows: [
          { tmdb_id: 100, kind: 'like', occurred_at: '2026-04-26T10:00:00.000Z' },
          { tmdb_id: 200, kind: 'like', occurred_at: '2026-04-26T10:00:00.000Z' },
          { tmdb_id: 300, kind: 'dislike', occurred_at: '2026-04-26T10:00:00.000Z' },
        ],
      });

      const marks = await tasteSignalService.getExplicitMarks(42, 'movie');
      expect(marks.likedTmdbIds.sort()).toEqual([100, 200]);
      expect(marks.dislikedTmdbIds).toEqual([300]);

      const [sql, params] = mockedQuery.mock.calls[0];
      expect(sql).toMatch(/source = 'explicit'/);
      expect(sql).toMatch(/kind IN \('like', 'dislike'\)/);
      expect(params).toEqual([42, 'movie']);

      // No overlap → no healing DELETE issued.
      const healDelete = mockedQuery.mock.calls.find(
        (c: unknown[]) =>
          typeof c[0] === 'string' &&
          /DELETE FROM taste_signals/.test(c[0] as string) &&
          /\(tmdb_id, kind\) IN/.test(c[0] as string),
      );
      expect(healDelete).toBeUndefined();
    });

    it('returns empty arrays when no rows', async () => {
      mockedQuery.mockResolvedValueOnce({ rows: [] });
      const marks = await tasteSignalService.getExplicitMarks(42, 'movie');
      expect(marks.likedTmdbIds).toEqual([]);
      expect(marks.dislikedTmdbIds).toEqual([]);
    });

    it('heals legacy data: when an id appears in both like and dislike, deletes the older row and returns only the newer kind', async () => {
      // tmdbId 500 (person) has BOTH explicit like + dislike. The like is
      // older, so the dislike wins and the like gets DELETEd from DB.
      mockedQuery.mockResolvedValueOnce({
        rows: [
          { tmdb_id: 500, kind: 'like', occurred_at: '2026-04-25T10:00:00.000Z' },
          { tmdb_id: 500, kind: 'dislike', occurred_at: '2026-04-26T10:00:00.000Z' },
          { tmdb_id: 600, kind: 'like', occurred_at: '2026-04-26T10:00:00.000Z' },
        ],
      });

      const marks = await tasteSignalService.getExplicitMarks(7, 'person');

      // 500 is now only in disliked (the newer kind); 600 is in liked.
      expect(marks.likedTmdbIds).toEqual([600]);
      expect(marks.dislikedTmdbIds).toEqual([500]);

      const healDelete = mockedQuery.mock.calls.find(
        (c: unknown[]) =>
          typeof c[0] === 'string' &&
          /DELETE FROM taste_signals/.test(c[0] as string) &&
          /\(tmdb_id, kind\) IN/.test(c[0] as string),
      );
      expect(healDelete).toBeDefined();
      const [, params] = healDelete!;
      // userId, mediaType, then (tmdbId, loser-kind) tuple values.
      expect(params).toEqual([7, 'person', 500, 'like']);
    });

    it('heal failure is non-fatal: returns deduplicated partition even when the DELETE throws', async () => {
      // First call is the SELECT; second (DELETE) throws.
      mockedQuery
        .mockResolvedValueOnce({
          rows: [
            { tmdb_id: 500, kind: 'like', occurred_at: '2026-04-26T10:00:00.000Z' },
            { tmdb_id: 500, kind: 'dislike', occurred_at: '2026-04-25T10:00:00.000Z' },
          ],
        })
        .mockRejectedValueOnce(new Error('db transient'));

      const marks = await tasteSignalService.getExplicitMarks(7, 'person');

      // Newer kind (like) wins; older (dislike) is omitted from the
      // response even though the DB delete failed.
      expect(marks.likedTmdbIds).toEqual([500]);
      expect(marks.dislikedTmdbIds).toEqual([]);
    });
  });
});
