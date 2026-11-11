/// <reference types="jest" />

/**
 * Regression tests for the full-scan library wipe.
 *
 * A forced full sync on 2026-08-09 deactivated 1690 of 1717 movies that were
 * all still on Plex, which (since availability resolves only from `plex_movies`)
 * made the entire library report as "not on Plex".
 *
 * Cause: `syncMovie` skips the database write for unchanged content, so
 * `synced_at` is never refreshed for those rows — but `markInactiveContent`
 * used `synced_at < NOW() - 2 hours` as its proxy for "not seen in this scan".
 * Every unchanged movie therefore looked removed.
 *
 * Deactivation must be driven by the set of rating keys Plex actually returned,
 * never by write side effects of the skip optimization.
 */

jest.mock('../plexService');
jest.mock('../plexLibraryService');
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../../shared/utils/configHelper');
jest.mock('../../../admin/services/apiResponseCacheService');
jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({
  __esModule: true,
  default: { invalidateTVShow: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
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

import { Pool } from 'pg';
import { PlexSyncService } from '../plexSyncService';
import plexService from '../plexService';
import plexLibraryService from '../plexLibraryService';
import settingsService from '../../../admin/services/settingsService';
import configHelper from '../../../../shared/utils/configHelper';
import ApiResponseCacheService from '../../../admin/services/apiResponseCacheService';
import tvShowCacheService from '../../../tv-shows/services/tvShowCacheService';

/** Plex items that are already in the database, unchanged since the last sync. */
const PLEX_MOVIES = [
  { ratingKey: '101', title: 'The Hunt for Red October', year: 1990, updatedAt: 1000, guid: 'plex://movie/101' },
  { ratingKey: '102', title: 'Heat', year: 1995, updatedAt: 1000, guid: 'plex://movie/102' },
  { ratingKey: '103', title: 'Ronin', year: 1998, updatedAt: 1000, guid: 'plex://movie/103' },
];

/** `movieNeedsUpdate` compares against this and concludes "unchanged" → skip. */
const dbRowFor = (movie: { title: string; year: number }) => ({
  // Well after the Plex updatedAt above, so plexMetadataUpdated is false.
  updated_at: new Date('2030-01-01T00:00:00Z'),
  view_count: 0,
  title: movie.title,
  year: movie.year,
  tmdb_id: 1669,
  imdb_id: 'tt0099810',
  background_square_url: 'http://example.com/bg.jpg',
  clearlogo_url: 'http://example.com/logo.png',
});

/** Collapse SQL whitespace so assertions don't depend on indentation. */
const normalize = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('PlexSyncService full-scan deactivation', () => {
  let service: PlexSyncService;
  let mockPool: jest.Mocked<Pool>;
  let mockQuery: jest.MockedFunction<any>;

  /** Every `UPDATE plex_movies ... is_active = false` issued during the sync. */
  const movieDeactivationCalls = () =>
    mockQuery.mock.calls.filter(
      ([sql]: [string]) =>
        typeof sql === 'string' &&
        /UPDATE\s+plex_movies/i.test(sql) &&
        /is_active\s*=\s*false/i.test(sql)
    );

  beforeEach(() => {
    (PlexSyncService as any).instance = undefined;

    mockPool = { query: jest.fn() } as any;
    mockQuery = mockPool.query as jest.MockedFunction<any>;

    // Route queries by SQL so unchanged movies take the skip path.
    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (typeof sql === 'string' && /FROM\s+plex_movies/i.test(sql) && /plex_rating_key\s*=\s*\$1/i.test(sql)) {
        const movie = PLEX_MOVIES.find(m => m.ratingKey === (params?.[0] as string));
        return movie ? { rows: [dbRowFor(movie)], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    });

    service = PlexSyncService.getInstance(mockPool as Pool);

    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
      const defaults: Record<string, { value: string }> = {
        plex_sync_enabled: { value: 'true' },
        plex_sync_interval_minutes: { value: '60' },
        plex_sync_episodes: { value: 'false' },
        newsletter_enabled: { value: 'false' },
      };
      return defaults[key] || null;
    });
    (settingsService.updateSetting as jest.Mock).mockResolvedValue(undefined);

    (plexLibraryService.getLibraries as jest.Mock).mockResolvedValue([
      { key: '1', title: 'Movies', type: 'movie' },
    ]);
    (plexLibraryService.getMoviesFromLibrary as jest.Mock).mockResolvedValue(PLEX_MOVIES);
    (plexLibraryService.getTVShowsFromLibrary as jest.Mock).mockResolvedValue([]);
    (plexService.getPlexServerUrl as jest.Mock).mockResolvedValue('http://localhost:32400');
    (configHelper.getPlexServerUrl as jest.Mock).mockResolvedValue('http://localhost:32400');
    (configHelper.getPlexToken as jest.Mock).mockResolvedValue('test-token');

    (ApiResponseCacheService as any).mockImplementation(() => ({
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      invalidate: jest.fn().mockResolvedValue(undefined),
    }));
  });

  afterEach(() => {
    service.stop();
    jest.clearAllMocks();
  });

  it('does not deactivate unchanged movies that are still in the Plex library', async () => {
    const stats = await service.triggerManualSync(true);

    // All three were seen and skipped as unchanged — none was removed from Plex.
    expect(stats.moviesSkipped).toBe(3);
    expect(stats.moviesDeactivated).toBe(0);
  });

  it('scopes deactivation to rating keys Plex did not return', async () => {
    await service.triggerManualSync(true);

    const calls = movieDeactivationCalls();
    expect(calls).toHaveLength(1);

    const [sql, params] = calls[0];

    // The predicate must EXCLUDE the seen keys. Asserting only that the params
    // carry them would pass just as happily if the NOT were dropped — which
    // would deactivate exactly the movies that are on Plex, i.e. reproduce the
    // outage these tests exist to prevent.
    expect(normalize(sql)).toMatch(/NOT \( ?plex_rating_key = ANY/);

    // And it must name every key Plex returned, so no present movie is missed.
    expect(params?.[0]).toEqual(expect.arrayContaining(['101', '102', '103']));
    expect(params?.[0]).toHaveLength(3);
  });

  it('reports the rows the database deactivated', async () => {
    // One row in plex_movies is no longer in the Plex library, so the UPDATE
    // matches it. The count has to reach the caller, not be swallowed.
    mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (typeof sql === 'string' && /FROM\s+plex_movies/i.test(sql) && /plex_rating_key\s*=\s*\$1/i.test(sql)) {
        const movie = PLEX_MOVIES.find(m => m.ratingKey === (params?.[0] as string));
        return movie ? { rows: [dbRowFor(movie)], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (typeof sql === 'string' && /UPDATE\s+plex_movies/i.test(sql) && /is_active\s*=\s*false/i.test(sql)) {
        return { rows: [{ plex_rating_key: '999', tmdb_id: null }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    const stats = await service.triggerManualSync(true);

    expect(stats.moviesDeactivated).toBe(1);
  });

  describe('when a TV show is removed from Plex', () => {
    // The removed show is the 2018 "Magnum P.I." reboot; the one still on
    // Plex is a different show that must be left alone.
    const PLEX_SHOWS = [{ ratingKey: '200', title: 'Heat Wave', year: 2001, updatedAt: 1000, guid: 'plex://show/200' }];

    beforeEach(() => {
      (plexLibraryService.getLibraries as jest.Mock).mockResolvedValue([
        { key: '1', title: 'Movies', type: 'movie' },
        { key: '2', title: 'TV Shows', type: 'show' },
      ]);
      (plexLibraryService.getTVShowsFromLibrary as jest.Mock).mockResolvedValue(PLEX_SHOWS);
      (plexLibraryService.getEpisodesForShow as jest.Mock).mockResolvedValue([]);

      mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
        if (typeof sql === 'string' && /FROM\s+plex_movies/i.test(sql) && /plex_rating_key\s*=\s*\$1/i.test(sql)) {
          const movie = PLEX_MOVIES.find(m => m.ratingKey === (params?.[0] as string));
          return movie ? { rows: [dbRowFor(movie)], rowCount: 1 } : { rows: [], rowCount: 0 };
        }
        if (typeof sql === 'string' && /UPDATE\s+plex_tv_shows/i.test(sql) && /is_active\s*=\s*false/i.test(sql)) {
          return { rows: [{ plex_rating_key: '53322', tmdb_id: 79593 }], rowCount: 1 };
        }
        if (typeof sql === 'string' && /UPDATE\s+plex_tv_episodes/i.test(sql) && /is_active\s*=\s*false/i.test(sql)) {
          return { rows: [], rowCount: 20 };
        }
        return { rows: [], rowCount: 0 };
      });
    });

    const episodeDeactivationCalls = () =>
      mockQuery.mock.calls.filter(
        ([sql]: [string]) =>
          typeof sql === 'string' &&
          /UPDATE\s+plex_tv_episodes/i.test(sql) &&
          /is_active\s*=\s*false/i.test(sql)
      );

    it("deactivates the removed show's episodes too", async () => {
      const stats = await service.triggerManualSync(true);
      expect(stats.errors).toEqual([]);

      expect(stats.tvShowsDeactivated).toBe(1);
      const calls = episodeDeactivationCalls();
      expect(calls).toHaveLength(1);
      expect(normalize(calls[0][0])).toMatch(/show_rating_key = ANY/);
      expect(calls[0][1]?.[0]).toEqual(['53322']);
      expect(stats.episodesDeactivated).toBe(20);
    });

    it("clears the removed show's tv_show_cache entry so it stops reporting as available", async () => {
      await service.triggerManualSync(true);

      expect(tvShowCacheService.invalidateTVShow).toHaveBeenCalledWith(79593);
    });

    it('touches no episodes or cache entries when no show was removed', async () => {
      mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
        if (typeof sql === 'string' && /FROM\s+plex_movies/i.test(sql) && /plex_rating_key\s*=\s*\$1/i.test(sql)) {
          const movie = PLEX_MOVIES.find(m => m.ratingKey === (params?.[0] as string));
          return movie ? { rows: [dbRowFor(movie)], rowCount: 1 } : { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      });

      const stats = await service.triggerManualSync(true);

      expect(episodeDeactivationCalls()).toHaveLength(0);
      expect(tvShowCacheService.invalidateTVShow).not.toHaveBeenCalled();
      expect(stats.episodesDeactivated).toBe(0);
    });
  });

  it('does not deactivate when one of several movie libraries comes back empty', async () => {
    // Plex answers 200 with no Metadata both for a genuinely empty section and
    // for one it is mid-rebuild on. The second library keeps the seen-set
    // non-empty, so size alone cannot detect the hole.
    (plexLibraryService.getLibraries as jest.Mock).mockResolvedValue([
      { key: '1', title: 'Movies', type: 'movie' },
      { key: '3', title: '4K Movies', type: 'movie' },
    ]);
    (plexLibraryService.getMoviesFromLibrary as jest.Mock).mockImplementation(
      async (libraryKey: string) => (libraryKey === '1' ? PLEX_MOVIES : [])
    );

    const stats = await service.triggerManualSync(true);

    expect(movieDeactivationCalls()).toHaveLength(0);
    expect(stats.moviesDeactivated).toBe(0);
  });

  it('does not deactivate anything when Plex returns an empty library', async () => {
    // An empty result here is far more likely to be a Plex-side failure than a
    // library that genuinely lost every movie. Treating it as authoritative is
    // how an outage becomes a library-wide false "removed from Plex".
    (plexLibraryService.getMoviesFromLibrary as jest.Mock).mockResolvedValue([]);

    const stats = await service.triggerManualSync(true);

    expect(movieDeactivationCalls()).toHaveLength(0);
    expect(stats.moviesDeactivated).toBe(0);
  });

  it('does not deactivate anything when a library sync failed', async () => {
    // A partial scan yields a partial seen-set; deactivating against it would
    // remove everything the failed library was holding.
    (plexLibraryService.getMoviesFromLibrary as jest.Mock).mockRejectedValue(
      new Error('Plex unreachable')
    );

    const stats = await service.triggerManualSync(true);

    expect(stats.errors.length).toBeGreaterThan(0);
    expect(movieDeactivationCalls()).toHaveLength(0);
    expect(stats.moviesDeactivated).toBe(0);
  });

  it('does not deactivate on an incremental sync', async () => {
    // Incremental syncs only look at recently changed items, so the seen-set is
    // never the whole library.
    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
      const values: Record<string, { value: string }> = {
        plex_sync_enabled: { value: 'true' },
        plex_sync_interval_minutes: { value: '60' },
        plex_sync_episodes: { value: 'false' },
        newsletter_enabled: { value: 'false' },
        // A full scan just ran, so this sync stays incremental.
        plex_sync_last_full_run: { value: new Date().toISOString() },
        plex_sync_last_run: { value: new Date().toISOString() },
      };
      return values[key] || null;
    });

    await service.triggerManualSync(false);

    expect(movieDeactivationCalls()).toHaveLength(0);
  });

  it('does not record a full scan that errored as a completed full scan', async () => {
    // Stamping the timestamp here would defer the next full scan another 24h
    // even though deactivation was skipped, so a persistently failing library
    // would mean removals are never detected.
    (plexLibraryService.getMoviesFromLibrary as jest.Mock).mockRejectedValue(
      new Error('Plex unreachable')
    );

    const stats = await service.triggerManualSync(true);

    expect(stats.errors.length).toBeGreaterThan(0);
    expect(settingsService.updateSetting).not.toHaveBeenCalledWith(
      'plex_sync_last_full_run',
      expect.anything()
    );
  });

  it('completes the sync when the settings write fails', async () => {
    // updateSetting throws when the key has no row (a schema predating the
    // migration that adds it). The sync itself succeeded — a missing
    // bookkeeping row must not throw past the work that follows.
    (settingsService.updateSetting as jest.Mock).mockRejectedValue(
      new Error('Setting not found: plex_sync_last_full_run')
    );

    const stats = await service.triggerManualSync(true);

    expect(stats.errors).toEqual([]);
    expect(stats.moviesSkipped).toBe(3);
  });

  it('falls back to the in-process full-scan time when the setting is unreadable', async () => {
    // Otherwise shouldPerformFullScan returns true forever and every hourly
    // sync becomes a multi-minute full library scan.
    (settingsService.updateSetting as jest.Mock).mockRejectedValue(new Error('Setting not found'));

    await service.triggerManualSync(true); // Records lastFullScanAt in memory.
    mockQuery.mockClear();

    await service.triggerManualSync(false); // Should stay incremental.

    expect(movieDeactivationCalls()).toHaveLength(0);
  });

  it('runs a full scan when the interval has elapsed since the last full scan', async () => {
    // The interval is measured against plex_sync_last_full_run. Reading
    // plex_sync_last_run instead meant the hourly incremental sync kept
    // resetting the clock and a full scan never came due.
    const thirtyHoursAgo = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
    (settingsService.getSetting as jest.Mock).mockImplementation(async (key: string) => {
      const values: Record<string, { value: string }> = {
        plex_sync_enabled: { value: 'true' },
        plex_sync_interval_minutes: { value: '60' },
        plex_sync_episodes: { value: 'false' },
        newsletter_enabled: { value: 'false' },
        plex_sync_full_scan_hours: { value: '24' },
        plex_sync_last_full_run: { value: thirtyHoursAgo },
        // Bumped an hour ago by the last incremental sync.
        plex_sync_last_run: { value: new Date(Date.now() - 60 * 60 * 1000).toISOString() },
      };
      return values[key] || null;
    });

    await service.triggerManualSync(false);

    // A full scan ran: deactivation was evaluated, and the full-run timestamp
    // was recorded.
    expect(movieDeactivationCalls()).toHaveLength(1);
    expect(settingsService.updateSetting).toHaveBeenCalledWith(
      'plex_sync_last_full_run',
      expect.any(String)
    );
  });
});
