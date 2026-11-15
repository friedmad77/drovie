/// <reference types="jest" />

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
    serviceDebug: jest.fn(),
  }),
}));

import { resolveEpisodeAvailabilityByTmdbId } from '../plexEpisodeSyncLookup';

describe('resolveEpisodeAvailabilityByTmdbId', () => {
  it('returns available with episode + show rating keys when an active episode exists', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{ plex_rating_key: 'ep-123', show_rating_key: '52632' }],
      rowCount: 1,
    });
    const pool = { query };

    const result = await resolveEpisodeAvailabilityByTmdbId(pool, 61662, 6, 1);

    expect(result).toEqual({ isAvailable: true, ratingKey: 'ep-123', libraryKey: '52632', probeFailed: false });
  });

  it('matches by show tmdb id, season and episode (parameterized, active-only)', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ plex_rating_key: 'ep-1', show_rating_key: 's-1' }], rowCount: 1 });
    const pool = { query };

    await resolveEpisodeAvailabilityByTmdbId(pool, 61662, 6, 2);

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('plex_tv_shows');
    expect(sql).toContain('plex_tv_episodes');
    expect(sql).toContain('ps.tmdb_id = $1');
    expect(sql).toContain('pe.season_number = $2');
    expect(sql).toContain('pe.episode_number = $3');
    expect(sql).toContain('pe.is_active = true');
    expect(sql).toContain('ps.is_active = true');
    expect(params).toEqual([61662, 6, 2, null]);
  });

  it('returns an authoritative not-available when no matching active episode exists', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const pool = { query };

    const result = await resolveEpisodeAvailabilityByTmdbId(pool, 61662, 99, 99);

    expect(result).toEqual({ isAvailable: false, probeFailed: false });
  });

  it('short-circuits to not available without querying when tmdb id is missing', async () => {
    const query = jest.fn();
    const pool = { query };

    const result = await resolveEpisodeAvailabilityByTmdbId(pool, 0, 1, 1);

    // No id to resolve is a caller-side gap, not a lookup failure — but it is
    // equally not evidence the episode is absent, so callers must not persist it.
    expect(result).toEqual({ isAvailable: false, probeFailed: true });
    expect(query).not.toHaveBeenCalled();
  });

  it('reports probeFailed on query error instead of throwing', async () => {
    // Swallowing this into a bare `isAvailable: false` is the episode-side twin
    // of the movie bug: the forward check would persist `plex_available = false`
    // on a live row, re-arming the notification guard for the next tick.
    const query = jest.fn().mockRejectedValue(new Error('db down'));
    const pool = { query };

    const result = await resolveEpisodeAvailabilityByTmdbId(pool, 61662, 1, 1);

    expect(result).toEqual({ isAvailable: false, probeFailed: true });
  });
});
