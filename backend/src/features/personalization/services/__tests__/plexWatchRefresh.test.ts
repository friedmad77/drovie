/// <reference types="jest" />
// PLX-342: nightly re-scan, live scrobble signals, and the job tying them.

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { getUserMovieWatchStatus: jest.fn(), getUserEpisodeWatchStatus: jest.fn() },
}));
jest.mock('../tasteSignalService', () => ({
  __esModule: true,
  default: { writeBatch: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  })),
}));

import { pool } from '../../../../shared/database/db';
import plexSearchService from '../../../plex/services/plexSearchService';
import tasteSignalService from '../tasteSignalService';
import plexHistoryWarmupService, { REFRESH_RECENT_VIEW_DAYS } from '../plexHistoryWarmupService';
import plexTvHistoryWarmupService from '../plexTvHistoryWarmupService';
import plexScrobbleSignalService from '../plexScrobbleSignalService';
import plexWatchHistoryRefreshJob from '../plexWatchHistoryRefreshJob';
import { IMPLICIT_WEIGHTS } from '../../types';

const q = pool.query as jest.Mock;
const movieStatus = plexSearchService.getUserMovieWatchStatus as jest.Mock;
const episodeStatus = plexSearchService.getUserEpisodeWatchStatus as jest.Mock;
const writeBatch = tasteSignalService.writeBatch as jest.Mock;

beforeEach(() => {
  q.mockReset();
  movieStatus.mockReset();
  episodeStatus.mockReset();
  writeBatch.mockReset();
});

describe('plexHistoryWarmupService.refresh', () => {
  it('scans synced and recently viewed movies, ignores the stamp, and moves rewatches forward', async () => {
    q.mockImplementation(async (sql: string) => {
      if (sql.includes('plex_token')) return { rows: [{ plex_token: 'tok' }] };
      if (sql.includes('FROM plex_movies')) {
        return { rows: [{ tmdb_id: 1, plex_rating_key: 'a' }, { tmdb_id: 2, plex_rating_key: 'b' }] };
      }
      if (sql.includes('INSERT INTO taste_signals')) return { rows: [], rowCount: 1 };
      throw new Error(`unexpected: ${sql}`);
    });
    movieStatus.mockImplementation(async (key: string) =>
      key === 'a' ? { isWatched: true, viewCount: 1, lastViewedAt: 1763200000 } : { isWatched: false });

    const written = await plexHistoryWarmupService.refresh(9);

    expect(written).toBe(1);
    const candidateCall = q.mock.calls.find(c => String(c[0]).includes('FROM plex_movies'))!;
    expect(candidateCall[0]).toMatch(/last_viewed_at > NOW\(\) - make_interval/);
    expect(candidateCall[1]).toEqual([200, REFRESH_RECENT_VIEW_DAYS]);
    const insert = q.mock.calls.find(c => String(c[0]).includes('INSERT INTO taste_signals'))!;
    expect(insert[0]).toMatch(/GREATEST\(taste_signals.occurred_at, EXCLUDED.occurred_at\)/);
    expect(insert[1]).toEqual([9, 1, 'watched', IMPLICIT_WEIGHTS.watched, new Date(1763200000 * 1000).toISOString()]);
    // Never touches the one-shot stamp.
    expect(q.mock.calls.some(c => String(c[0]).includes('watch_history_warmed_at'))).toBe(false);
  });

  it('does nothing without a Plex token', async () => {
    q.mockResolvedValue({ rows: [{ plex_token: null }] });
    expect(await plexHistoryWarmupService.refresh(9)).toBe(0);
    expect(q).toHaveBeenCalledTimes(1);
  });
});

describe('plexTvHistoryWarmupService.refresh', () => {
  it('checks recently viewed episodes and writes one, latest, signal per show', async () => {
    q.mockImplementation(async (sql: string) => {
      if (sql.includes('plex_token')) return { rows: [{ plex_token: 'tok' }] };
      if (sql.includes('WITH candidate_shows')) {
        return { rows: [{ tmdb_id: 50, show_rating_key: 's', episode_rating_key: 'pilot' }] };
      }
      if (sql.includes('DISTINCT ON (s.plex_rating_key)')) {
        return { rows: [{ tmdb_id: 50, show_rating_key: 's', episode_rating_key: 'e9' }] };
      }
      if (sql.includes('INSERT INTO taste_signals')) return { rows: [], rowCount: 1 };
      throw new Error(`unexpected: ${sql}`);
    });
    episodeStatus.mockImplementation(async (key: string) =>
      ({ isWatched: true, viewCount: 1, lastViewedAt: key === 'pilot' ? 1600000000 : 1763200000 }));

    expect(await plexTvHistoryWarmupService.refresh(3)).toBe(1);
    const inserts = q.mock.calls.filter(c => String(c[0]).includes('INSERT INTO taste_signals'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1]).toEqual([3, 'tv', 50, 'watched', IMPLICIT_WEIGHTS.watched, new Date(1763200000 * 1000).toISOString()]);
  });
});

describe('plexScrobbleSignalService.record', () => {
  it('records a finished movie for the account matched by plex id', async () => {
    q.mockImplementation(async (sql: string, params: unknown[]) => {
      if (sql.includes('FROM plex_movies')) return { rows: [{ tmdb_id: 550 }] };
      if (sql.includes('plex_id = $1')) return { rows: params[0] === '42' ? [{ id: 7 }] : [] };
      throw new Error(`unexpected: ${sql}`);
    });

    const ok = await plexScrobbleSignalService.record({ id: 42, title: 'dave' }, { type: 'movie', ratingKey: '123', lastViewedAt: 1763200000 });

    expect(ok).toBe(true);
    expect(writeBatch).toHaveBeenCalledWith(7, [{
      tmdbId: 550, mediaType: 'movie', kind: 'watched', source: 'implicit',
      weight: IMPLICIT_WEIGHTS.watched, occurredAt: new Date(1763200000 * 1000).toISOString(),
    }]);
  });

  it('maps an episode to its show and falls back to the account name', async () => {
    q.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM plex_tv_shows')) return { rows: [{ tmdb_id: 1399 }] };
      if (sql.includes('plex_id = $1')) return { rows: [] }; // owner reports a local id
      if (sql.includes('LOWER(username)')) return { rows: [{ id: 1 }] };
      throw new Error(`unexpected: ${sql}`);
    });

    await plexScrobbleSignalService.record({ id: 1, title: 'Friedmad' }, { type: 'episode', ratingKey: 'ep', grandparentRatingKey: 'show' });

    expect(writeBatch).toHaveBeenCalledWith(1, [expect.objectContaining({ tmdbId: 1399, mediaType: 'tv', kind: 'watched' })]);
  });

  it('skips an ambiguous account name rather than guessing', async () => {
    q.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM plex_movies')) return { rows: [{ tmdb_id: 550 }] };
      if (sql.includes('plex_id = $1')) return { rows: [] };
      if (sql.includes('LOWER(username)')) return { rows: [{ id: 1 }, { id: 2 }] };
      throw new Error(`unexpected: ${sql}`);
    });

    expect(await plexScrobbleSignalService.record({ id: 1, title: 'kid' }, { type: 'movie', ratingKey: '1' })).toBe(false);
    expect(writeBatch).not.toHaveBeenCalled();
  });

  it('skips titles that are not in the synced library, and never throws', async () => {
    q.mockResolvedValueOnce({ rows: [] });
    expect(await plexScrobbleSignalService.record({ id: 1 }, { type: 'movie', ratingKey: 'x' })).toBe(false);
    q.mockRejectedValueOnce(new Error('db down'));
    expect(await plexScrobbleSignalService.record({ id: 1 }, { type: 'movie', ratingKey: 'x' })).toBe(false);
    expect(await plexScrobbleSignalService.record({ id: 1 }, { type: 'track', ratingKey: 'x' })).toBe(false);
    expect(writeBatch).not.toHaveBeenCalled();
  });
});

describe('plexWatchHistoryRefreshJob.runNow', () => {
  it('refreshes only the media types each user has already been warmed for', async () => {
    q.mockResolvedValueOnce({
      rows: [
        { id: 1, movies_warmed: true, tv_warmed: true },
        { id: 2, movies_warmed: true, tv_warmed: false },
      ],
    });
    const movies = jest.spyOn(plexHistoryWarmupService, 'refresh').mockResolvedValue(2);
    const tv = jest.spyOn(plexTvHistoryWarmupService, 'refresh').mockResolvedValue(1);

    expect(await plexWatchHistoryRefreshJob.runNow()).toEqual({ users: 2, signals: 5 });
    expect(movies.mock.calls).toEqual([[1], [2]]);
    expect(tv.mock.calls).toEqual([[1]]);
    movies.mockRestore();
    tv.mockRestore();
  });

  it('carries on past a user that fails', async () => {
    q.mockResolvedValueOnce({ rows: [{ id: 1, movies_warmed: true, tv_warmed: false }, { id: 2, movies_warmed: true, tv_warmed: false }] });
    const movies = jest.spyOn(plexHistoryWarmupService, 'refresh')
      .mockRejectedValueOnce(new Error('PMS down'))
      .mockResolvedValueOnce(3);

    expect(await plexWatchHistoryRefreshJob.runNow()).toEqual({ users: 2, signals: 3 });
    movies.mockRestore();
  });
});
