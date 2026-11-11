/// <reference types="jest" />

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { getUserEpisodeWatchStatus: jest.fn() },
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
import plexTvHistoryWarmupService from '../plexTvHistoryWarmupService';
import { IMPLICIT_WEIGHTS } from '../../types';

const mockedQuery = pool.query as jest.Mock;
const mockedGetWatchStatus = plexSearchService.getUserEpisodeWatchStatus as jest.Mock;

describe('plexTvHistoryWarmupService.warm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('short-circuits when already warmed', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ tv_watch_history_warmed_at: new Date() }] });

    await plexTvHistoryWarmupService.warm(99);

    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedGetWatchStatus).not.toHaveBeenCalled();
  });

  it('skips PMS fetch and stamps when user has no plex_token', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ tv_watch_history_warmed_at: null }] }) // isWarmed
      .mockResolvedValueOnce({ rows: [{ plex_token: null }] })                 // getUserPlexToken
      .mockResolvedValueOnce({ rowCount: 1 });                                 // stampWarmedAt

    await plexTvHistoryWarmupService.warm(98);

    expect(mockedGetWatchStatus).not.toHaveBeenCalled();
    expect(mockedQuery).toHaveBeenCalledTimes(3);
    // Final query stamps the TV-specific column, not the movies one.
    const lastCall = mockedQuery.mock.calls[mockedQuery.mock.calls.length - 1];
    expect(lastCall[0]).toMatch(/tv_watch_history_warmed_at/);
  });

  it('writes derived signals with media_type=tv and stamps warmed_at on the happy path', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ tv_watch_history_warmed_at: null }] })
      .mockResolvedValueOnce({ rows: [{ plex_token: 'plex-tok' }] })
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 1396, show_rating_key: 's1', episode_rating_key: 'e1' },
          { tmdb_id: 2190, show_rating_key: 's2', episode_rating_key: 'e2' },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1 }) // insertSignals
      .mockResolvedValueOnce({ rowCount: 1 }); // stampWarmedAt

    mockedGetWatchStatus
      .mockResolvedValueOnce({ isWatched: true, viewCount: 5, lastViewedAt: 1700000000 })
      .mockResolvedValueOnce({ isWatched: false, viewCount: 0 }); // unwatched -> no signal

    await plexTvHistoryWarmupService.warm(97);

    expect(mockedGetWatchStatus).toHaveBeenCalledTimes(2);

    const insertCall = mockedQuery.mock.calls.find(([sql]) =>
      typeof sql === 'string' && sql.includes('INSERT INTO taste_signals'),
    );
    expect(insertCall).toBeDefined();
    const insertParams = insertCall![1] as unknown[];
    // Layout: [userId, mediaType, tmdbId, kind, weight, occurredAt]
    expect(insertParams).toHaveLength(6);
    expect(insertParams[0]).toBe(97);
    expect(insertParams[1]).toBe('tv');
    expect(insertParams[2]).toBe(1396); // show tmdb_id
    expect(insertParams[3]).toBe('watched');
    expect(insertParams[4]).toBe(IMPLICIT_WEIGHTS.watched);

    // Final query is the stamp.
    const lastCall = mockedQuery.mock.calls[mockedQuery.mock.calls.length - 1];
    expect(lastCall[0]).toMatch(/tv_watch_history_warmed_at/);
  });

  it('skips the INSERT when no positive signals derived', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ tv_watch_history_warmed_at: null }] })
      .mockResolvedValueOnce({ rows: [{ plex_token: 'plex-tok' }] })
      .mockResolvedValueOnce({
        rows: [{ tmdb_id: 1396, show_rating_key: 's1', episode_rating_key: 'e1' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 }); // stamp only

    mockedGetWatchStatus.mockResolvedValueOnce({ isWatched: false, viewCount: 0 });

    await plexTvHistoryWarmupService.warm(96);

    expect(mockedQuery).toHaveBeenCalledTimes(4);
    const calls = mockedQuery.mock.calls.map(c => c[0] as string);
    expect(calls.some(s => s.includes('INSERT INTO taste_signals'))).toBe(false);
  });

  it('filters out abandoned signals (TV treats partial episode watches differently from movies)', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ tv_watch_history_warmed_at: null }] })
      .mockResolvedValueOnce({ rows: [{ plex_token: 'plex-tok' }] })
      .mockResolvedValueOnce({
        rows: [{ tmdb_id: 1396, show_rating_key: 's1', episode_rating_key: 'e1' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 }); // stamp only — no insert expected

    // 15% watched — deriveSignal would emit 'abandoned' for movies, but TV
    // warmup drops those.
    mockedGetWatchStatus.mockResolvedValueOnce({
      isWatched: false,
      viewCount: 0,
      viewOffset: 1500,
      duration: 10000,
    });

    await plexTvHistoryWarmupService.warm(95);

    const insertCall = mockedQuery.mock.calls.find(([sql]) =>
      typeof sql === 'string' && sql.includes('INSERT INTO taste_signals'),
    );
    expect(insertCall).toBeUndefined();
  });

  it('continues past per-item fetch failures', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ tv_watch_history_warmed_at: null }] })
      .mockResolvedValueOnce({ rows: [{ plex_token: 'plex-tok' }] })
      .mockResolvedValueOnce({
        rows: [
          { tmdb_id: 1396, show_rating_key: 's1', episode_rating_key: 'e1' },
          { tmdb_id: 2190, show_rating_key: 's2', episode_rating_key: 'e2' },
        ],
      })
      .mockResolvedValueOnce({ rowCount: 1 }) // insert
      .mockResolvedValueOnce({ rowCount: 1 }); // stamp

    mockedGetWatchStatus
      .mockRejectedValueOnce(new Error('PMS unreachable'))
      .mockResolvedValueOnce({ isWatched: true, viewCount: 1 });

    await plexTvHistoryWarmupService.warm(94);

    expect(mockedGetWatchStatus).toHaveBeenCalledTimes(2);
    const insertCall = mockedQuery.mock.calls.find(([sql]) =>
      typeof sql === 'string' && sql.includes('INSERT INTO taste_signals'),
    );
    expect(insertCall).toBeDefined();
    const params = insertCall![1] as unknown[];
    expect(params[2]).toBe(2190); // only the surviving show was inserted
  });
});
