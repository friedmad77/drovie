/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { getUserMovieWatchStatus: jest.fn() },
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
import plexSearchService from '../../../plex/services/plexSearchService';
import plexHistoryWarmupService from '../plexHistoryWarmupService';
import { deriveSignal } from '../plexWatchSignal';
import { IMPLICIT_WEIGHTS } from '../../types';

const mockedQuery = pool.query as jest.Mock;
const mockedGetWatchStatus = plexSearchService.getUserMovieWatchStatus as jest.Mock;

describe('deriveSignal', () => {
  it('emits a watched signal when viewCount >= 1', () => {
    const result = deriveSignal(550, {
      isWatched: true,
      viewCount: 1,
      lastViewedAt: 1700000000,
    });
    expect(result).toEqual({
      tmdbId: 550,
      kind: 'watched',
      weight: IMPLICIT_WEIGHTS.watched,
      occurredAt: new Date(1700000000 * 1000).toISOString(),
    });
  });

  it('emits a watched signal when viewOffset >= 90% of duration', () => {
    const result = deriveSignal(7, {
      isWatched: false,
      viewCount: 0,
      viewOffset: 9500,
      duration: 10000,
    });
    expect(result?.kind).toBe('watched');
  });

  it('emits an abandoned signal when 5%-20% of runtime watched', () => {
    const result = deriveSignal(7, {
      isWatched: false,
      viewCount: 0,
      viewOffset: 1500,
      duration: 10000, // 15% — in the abandon band
    });
    expect(result).toEqual({
      tmdbId: 7,
      kind: 'abandoned',
      weight: IMPLICIT_WEIGHTS.abandoned,
      occurredAt: expect.any(String),
    });
  });

  it('emits no signal when partway in but past the abandon band', () => {
    const result = deriveSignal(7, {
      isWatched: false,
      viewCount: 0,
      viewOffset: 5000,
      duration: 10000, // 50% — neither abandoned nor completed
    });
    expect(result).toBeNull();
  });

  it('emits no signal when totally unwatched', () => {
    expect(deriveSignal(7, { isWatched: false, viewCount: 0 })).toBeNull();
  });

  it('falls back to NOW() when lastViewedAt is missing', () => {
    const before = Date.now();
    const result = deriveSignal(1, { isWatched: true, viewCount: 1 });
    const ts = new Date(result!.occurredAt).getTime();
    expect(ts).toBeGreaterThanOrEqual(before);
  });
});

describe('plexHistoryWarmupService.warm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('short-circuits when already warmed', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ watch_history_warmed_at: new Date() }] });

    await plexHistoryWarmupService.warm(99);

    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedGetWatchStatus).not.toHaveBeenCalled();
  });

  it('skips PMS fetch and stamps when user has no plex_token', async () => {
    mockedQuery
      // isWarmed
      .mockResolvedValueOnce({ rows: [{ watch_history_warmed_at: null }] })
      // getUserPlexToken
      .mockResolvedValueOnce({ rows: [{ plex_token: null }] })
      // stampWarmedAt
      .mockResolvedValueOnce({ rowCount: 1 });

    await plexHistoryWarmupService.warm(98);

    expect(mockedGetWatchStatus).not.toHaveBeenCalled();
    expect(mockedQuery).toHaveBeenCalledTimes(3);
  });

  it('writes derived signals and stamps warmed_at on the happy path', async () => {
    mockedQuery
      // isWarmed
      .mockResolvedValueOnce({ rows: [{ watch_history_warmed_at: null }] })
      // getUserPlexToken
      .mockResolvedValueOnce({ rows: [{ plex_token: 'plex-tok' }] })
      // getCandidateMovies — two candidates
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 1, plex_rating_key: '101' },
          { tmdb_id: 2, plex_rating_key: '202' },
        ],
      })
      // insertSignals
      .mockResolvedValueOnce({ rowCount: 1 })
      // stampWarmedAt
      .mockResolvedValueOnce({ rowCount: 1 });

    mockedGetWatchStatus
      .mockResolvedValueOnce({ isWatched: true, viewCount: 2, lastViewedAt: 1700000000 })
      .mockResolvedValueOnce({ isWatched: false, viewCount: 0 }); // unwatched -> no signal

    await plexHistoryWarmupService.warm(97);

    expect(mockedGetWatchStatus).toHaveBeenCalledTimes(2);

    // Find the INSERT call and verify it only contains the watched row.
    const insertCall = mockedQuery.mock.calls.find(([sql]) =>
      typeof sql === 'string' && sql.includes('INSERT INTO taste_signals'),
    );
    expect(insertCall).toBeDefined();
    const insertParams = insertCall![1] as unknown[];
    // user_id then 4 fields per signal — one watched signal => 5 params total
    expect(insertParams).toHaveLength(5);
    expect(insertParams[0]).toBe(97);     // user_id
    expect(insertParams[1]).toBe(1);      // tmdb_id
    expect(insertParams[2]).toBe('watched');

    // Final query is the stamp.
    const lastCall = mockedQuery.mock.calls[mockedQuery.mock.calls.length - 1];
    expect(lastCall[0]).toMatch(/INSERT INTO user_taste_preferences/);
  });

  it('skips the INSERT when no signals derived', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ watch_history_warmed_at: null }] })
      .mockResolvedValueOnce({ rows: [{ plex_token: 'plex-tok' }] })
      .mockResolvedValueOnce({ rows: [{ tmdb_id: 1, plex_rating_key: '101' }] })
      .mockResolvedValueOnce({ rowCount: 1 }); // only the stamp

    mockedGetWatchStatus.mockResolvedValueOnce({ isWatched: false, viewCount: 0 });

    await plexHistoryWarmupService.warm(96);

    // 4 queries total (no insert), and last is the stamp.
    expect(mockedQuery).toHaveBeenCalledTimes(4);
    const calls = mockedQuery.mock.calls.map(c => c[0] as string);
    expect(calls.some(s => s.includes('INSERT INTO taste_signals'))).toBe(false);
  });

  it('continues past per-item fetch failures', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ watch_history_warmed_at: null }] })
      .mockResolvedValueOnce({ rows: [{ plex_token: 'plex-tok' }] })
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 1, plex_rating_key: '101' },
          { tmdb_id: 2, plex_rating_key: '202' },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1 }) // insert
      .mockResolvedValueOnce({ rowCount: 1 }); // stamp

    mockedGetWatchStatus
      .mockRejectedValueOnce(new Error('PMS unreachable'))
      .mockResolvedValueOnce({ isWatched: true, viewCount: 1 });

    await plexHistoryWarmupService.warm(95);

    expect(mockedGetWatchStatus).toHaveBeenCalledTimes(2);
    const insertCall = mockedQuery.mock.calls.find(([sql]) =>
      typeof sql === 'string' && sql.includes('INSERT INTO taste_signals'),
    );
    expect(insertCall).toBeDefined();
    const params = insertCall![1] as unknown[];
    expect(params[1]).toBe(2); // only the surviving tmdb_id was inserted
  });
});
