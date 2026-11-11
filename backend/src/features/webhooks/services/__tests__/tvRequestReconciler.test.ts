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

import {
  resolveShowTmdbIdFromRatingKey,
  reconcileEpisodeRequestsForShow,
  resolveSyncRatingKeyForEvent,
} from '../tvRequestReconciler';

describe('resolveSyncRatingKeyForEvent', () => {
  it('climbs an episode event to its owning show (grandparentRatingKey)', () => {
    expect(
      resolveSyncRatingKeyForEvent({ type: 'episode', ratingKey: 'ep-1', grandparentRatingKey: '52632', parentRatingKey: 'season-1' })
    ).toBe('52632');
  });

  it('climbs a season event to its owning show (parentRatingKey)', () => {
    expect(
      resolveSyncRatingKeyForEvent({ type: 'season', ratingKey: 'season-1', parentRatingKey: '52632' })
    ).toBe('52632');
  });

  it('uses the ratingKey directly for show and movie events', () => {
    expect(resolveSyncRatingKeyForEvent({ type: 'show', ratingKey: '52632' })).toBe('52632');
    expect(resolveSyncRatingKeyForEvent({ type: 'movie', ratingKey: 'm-1' })).toBe('m-1');
  });

  it('falls back to ratingKey when an episode event lacks grandparentRatingKey', () => {
    expect(resolveSyncRatingKeyForEvent({ type: 'episode', ratingKey: 'ep-1' })).toBe('ep-1');
  });

  it('returns undefined when there is no ratingKey', () => {
    expect(resolveSyncRatingKeyForEvent({ type: 'episode' })).toBeUndefined();
  });
});

describe('resolveShowTmdbIdFromRatingKey', () => {
  it('resolves a show rating key directly from plex_tv_shows', async () => {
    const query = jest.fn().mockResolvedValueOnce({ rows: [{ tmdb_id: 61662 }], rowCount: 1 });
    const pool = { query };

    const tmdbId = await resolveShowTmdbIdFromRatingKey(pool, '52632');

    expect(tmdbId).toBe(61662);
    // Should resolve on the first (show) lookup without the episode fallback.
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('resolves an episode rating key via its owning show', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // show lookup miss
      .mockResolvedValueOnce({ rows: [{ tmdb_id: 61662 }], rowCount: 1 }); // episode->show hit
    const pool = { query };

    const tmdbId = await resolveShowTmdbIdFromRatingKey(pool, 'ep-1');

    expect(tmdbId).toBe(61662);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('returns null when the rating key matches no synced show or episode', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const pool = { query };

    expect(await resolveShowTmdbIdFromRatingKey(pool, 'nope')).toBeNull();
  });
});

describe('reconcileEpisodeRequestsForShow', () => {
  const STATUSES = ['acquiring', 'approved', 'wanted', 'pending'];

  it('flips every matchable episode request that now exists in the sync tables', async () => {
    const matchingRows = [
      { id: '1', title: "Schitt's Creek", status: 'wanted', tmdb_id: 61662, content_type: 'episode', user_id: 7, season_number: 1, episode_number: 1, show_title: "Schitt's Creek", plex_rating_key: 'ep-101', show_rating_key: '52632' },
      { id: '2', title: "Schitt's Creek", status: 'wanted', tmdb_id: 61662, content_type: 'episode', user_id: 7, season_number: 1, episode_number: 2, show_title: "Schitt's Creek", plex_rating_key: 'ep-102', show_rating_key: '52632' },
    ];
    const query = jest.fn().mockResolvedValue({ rows: matchingRows, rowCount: matchingRows.length });
    const pool = { query };
    const updateRequestToAvailable = jest.fn().mockResolvedValue(undefined);
    const availabilityCheckService = { updateRequestToAvailable };

    const count = await reconcileEpisodeRequestsForShow(pool, availabilityCheckService, 61662, STATUSES, 'plex-webhook:library.new');

    expect(count).toBe(2);
    expect(updateRequestToAvailable).toHaveBeenCalledTimes(2);
    // Carries the episode's rating key as plexMovieKey and the show's rating
    // key as plexLibraryKey (preserves the show-library-reference invariant).
    expect(updateRequestToAvailable).toHaveBeenCalledWith(
      expect.objectContaining({ id: '1', content_type: 'episode', season_number: 1, episode_number: 1 }),
      'plex-webhook:library.new',
      { plexMovieKey: 'ep-101', plexLibraryKey: '52632' }
    );
    // Matching query is parameterized by statuses and show tmdb id.
    const [, params] = query.mock.calls[0];
    expect(params).toEqual([STATUSES, 61662]);
  });

  it('also matches episodes already flipped to available but not yet seen on Plex', async () => {
    // put.io completion moves a finished download to status='available' with
    // plex_available=false (the UI's "Downloaded"). Matching on the status list
    // alone skipped those rows, so library.new never sent the availability
    // notification for anything that had finished downloading.
    const query = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const pool = { query };

    await reconcileEpisodeRequestsForShow(pool, { updateRequestToAvailable: jest.fn() }, 61662, STATUSES, 'ctx');

    const [sql] = query.mock.calls[0];
    const normalized = sql.replace(/\s+/g, ' ');
    expect(normalized).toContain("r.status = 'available' AND r.plex_available = false");
  });

  it('returns 0 and does not update anything when no episode requests match', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    const pool = { query };
    const updateRequestToAvailable = jest.fn();
    const availabilityCheckService = { updateRequestToAvailable };

    const count = await reconcileEpisodeRequestsForShow(pool, availabilityCheckService, 61662, STATUSES, 'ctx');

    expect(count).toBe(0);
    expect(updateRequestToAvailable).not.toHaveBeenCalled();
  });

  it('keeps reconciling when one request update throws', async () => {
    const rows = [
      { id: '1', season_number: 1, episode_number: 1, content_type: 'episode', plex_rating_key: 'ep-1', show_title: 'X', tmdb_id: 1, status: 'wanted', user_id: 7, title: 'X' },
      { id: '2', season_number: 1, episode_number: 2, content_type: 'episode', plex_rating_key: 'ep-2', show_title: 'X', tmdb_id: 1, status: 'wanted', user_id: 7, title: 'X' },
    ];
    const query = jest.fn().mockResolvedValue({ rows, rowCount: rows.length });
    const pool = { query };
    const updateRequestToAvailable = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);
    const availabilityCheckService = { updateRequestToAvailable };

    const count = await reconcileEpisodeRequestsForShow(pool, availabilityCheckService, 1, STATUSES, 'ctx');

    expect(count).toBe(1); // only the successful one counts
    expect(updateRequestToAvailable).toHaveBeenCalledTimes(2);
  });
});
