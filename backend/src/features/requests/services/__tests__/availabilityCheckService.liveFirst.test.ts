/// <reference types="jest" />

jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: {
    canQueryLive: jest.fn(),
    isMovieAvailable: jest.fn(),
    getTVShowAvailability: jest.fn(),
  },
}));

jest.mock('../../../plex/services/plexEpisodeSyncLookup', () => ({
  __esModule: true,
  resolveEpisodeAvailabilityByTmdbId: jest.fn(),
}));

jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: {
    sendMovieAvailableEmail: jest.fn(),
    sendTVShowAvailableEmail: jest.fn(),
  },
}));

jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: { sendMediaAvailableNotification: jest.fn(), wasMediaAvailableRecentlySent: jest.fn().mockResolvedValue(false) },
}));

jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: { getMovieImages: jest.fn().mockResolvedValue(null) },
}));

jest.mock('../../../admin/services/apiResponseCacheService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    invalidateCache: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));

jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({
  __esModule: true,
  default: { invalidateTVShow: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../followNotifier', () => ({
  __esModule: true,
  notifyShowFollowers: jest.fn().mockResolvedValue(undefined),
  notifyMovieFollowers: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../notifications/services/notificationLogService', () => ({
  __esModule: true,
  default: { logNotification: jest.fn().mockResolvedValue(undefined) },
}));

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

import { Pool } from 'pg';
import plexSearchService from '../../../plex/services/plexSearchService';
import { resolveEpisodeAvailabilityByTmdbId } from '../../../plex/services/plexEpisodeSyncLookup';
import { createAvailabilityCheckService } from '../availabilityCheckService';

const mockPlex = plexSearchService as jest.Mocked<typeof plexSearchService>;
const mockEpisodeSyncLookup = resolveEpisodeAvailabilityByTmdbId as jest.MockedFunction<
  typeof resolveEpisodeAvailabilityByTmdbId
>;

// Distinctive fragment of the checkAndUpdateAllRequestsWithDetails driver query.
const DRIVER_QUERY = 'tv.poster_path as tv_poster_path';
// The sync-DB *availability* probe, as distinct from the artwork lookup that the
// notification path also runs against plex_movies.
const SYNC_DB_MOVIE_QUERY = 'SELECT plex_rating_key';

const movieRequest = {
  id: '1',
  tmdb_id: 550,
  title: 'Fight Club',
  status: 'available',
  content_type: 'movie',
  plex_available: false,
  year: 1999,
  requested_by: 'alice',
};

const episodeRequest = {
  id: '2',
  tmdb_id: 61662,
  title: 'Pilot',
  status: 'available',
  content_type: 'episode',
  plex_available: false,
  show_id: 'show-1',
  season_number: 1,
  episode_number: 1,
  show_title: "Schitt's Creek",
  first_air_date: '2015-01-13',
  requested_by: 'alice',
};

describe('AvailabilityCheckService live-first resolution (top-nav bulk check)', () => {
  let query: jest.Mock;
  let pool: Pool;
  let driverRows: Array<Record<string, unknown>>;
  let syncDbHasMovie: boolean;

  beforeEach(() => {
    jest.clearAllMocks();
    driverRows = [];
    syncDbHasMovie = false;

    query = jest.fn(async (sql: string) => {
      if (sql.includes(DRIVER_QUERY)) {
        return { rows: driverRows, rowCount: driverRows.length };
      }
      if (sql.includes(SYNC_DB_MOVIE_QUERY)) {
        return syncDbHasMovie
          ? { rows: [{ plex_rating_key: 'rk-550' }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT u.id, u.email, u.username')) {
        return { rows: [{ id: 7, email: null, username: 'alice' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    pool = { query } as unknown as Pool;
  });

  describe('movies', () => {
    it('asks Plex live and does not consult the synced table when live works', async () => {
      driverRows = [movieRequest];
      mockPlex.canQueryLive.mockResolvedValue(true);
      mockPlex.isMovieAvailable.mockResolvedValue(true);

      const result = await createAvailabilityCheckService(pool).checkAndUpdateAllRequestsWithDetails(
        ['pending', 'wanted', 'acquiring'],
        'Manual Plex Check'
      );

      expect(mockPlex.isMovieAvailable).toHaveBeenCalledWith('Fight Club', 1999, 550);
      expect(result.results[0].status).toBe('found');
      // A live answer is authoritative — no sync-table second-guessing.
      const syncCalls = query.mock.calls.filter(([sql]: [string]) => sql.includes(SYNC_DB_MOVIE_QUERY));
      expect(syncCalls).toHaveLength(0);
    });

    it('trusts a live negative instead of falling back to the stale synced table', async () => {
      driverRows = [movieRequest];
      syncDbHasMovie = true; // stale row that would wrongly say "available"
      mockPlex.canQueryLive.mockResolvedValue(true);
      mockPlex.isMovieAvailable.mockResolvedValue(false);

      const result = await createAvailabilityCheckService(pool).checkAndUpdateAllRequestsWithDetails(
        ['pending'],
        'Manual Plex Check'
      );

      expect(result.results[0].status).toBe('not_found');
      expect(result.summary.updatedCount).toBe(0);
    });

    it('falls back to the synced table when Plex cannot be queried at all', async () => {
      driverRows = [movieRequest];
      syncDbHasMovie = true;
      mockPlex.canQueryLive.mockResolvedValue(false);

      const result = await createAvailabilityCheckService(pool).checkAndUpdateAllRequestsWithDetails(
        ['pending'],
        'Manual Plex Check'
      );

      expect(mockPlex.isMovieAvailable).not.toHaveBeenCalled();
      expect(result.results[0].status).toBe('found');
    });
  });

  describe('episodes', () => {
    it('asks Plex live when the show resolves, without the sync lookup', async () => {
      driverRows = [episodeRequest];
      mockPlex.canQueryLive.mockResolvedValue(true);
      mockPlex.getTVShowAvailability.mockResolvedValue({
        isAvailable: true,
        showKey: 'show-rk',
        availableSeasons: { 1: { availableEpisodes: { 1: { isAvailable: true } } } },
      } as never);

      const result = await createAvailabilityCheckService(pool).checkAndUpdateAllRequestsWithDetails(
        ['pending'],
        'Manual Plex Check'
      );

      expect(result.results[0].status).toBe('found');
      expect(mockEpisodeSyncLookup).not.toHaveBeenCalled();
    });

    it('treats a live show-title miss as "could not ask" and falls back to the id-based lookup', async () => {
      driverRows = [episodeRequest];
      mockPlex.canQueryLive.mockResolvedValue(true);
      // Plex stores the show under a mismatched title, so the live lookup misses.
      mockPlex.getTVShowAvailability.mockResolvedValue({
        isAvailable: false,
        availableSeasons: {},
      } as never);
      mockEpisodeSyncLookup.mockResolvedValue({ isAvailable: true } as never);

      const result = await createAvailabilityCheckService(pool).checkAndUpdateAllRequestsWithDetails(
        ['pending'],
        'Manual Plex Check'
      );

      expect(mockEpisodeSyncLookup).toHaveBeenCalledWith(pool, 61662, 1, 1, undefined);
      expect(result.results[0].status).toBe('found');
    });

    it('walks a show once per sweep even with multiple requested episodes', async () => {
      driverRows = [
        episodeRequest,
        { ...episodeRequest, id: '3', episode_number: 2 },
        { ...episodeRequest, id: '4', episode_number: 3 },
      ];
      mockPlex.canQueryLive.mockResolvedValue(true);
      mockPlex.getTVShowAvailability.mockResolvedValue({
        isAvailable: true,
        showKey: 'show-rk',
        availableSeasons: {
          1: { availableEpisodes: { 1: { isAvailable: true }, 2: { isAvailable: true }, 3: { isAvailable: false } } },
        },
      } as never);

      const result = await createAvailabilityCheckService(pool).checkAndUpdateAllRequestsWithDetails(
        ['pending'],
        'Manual Plex Check'
      );

      // Three episode rows of one show → exactly one expensive show walk.
      expect(mockPlex.getTVShowAvailability).toHaveBeenCalledTimes(1);
      expect(result.results.map(r => r.status)).toEqual(['found', 'found', 'not_found']);
    });

    it('trusts a live negative once the show itself resolved', async () => {
      driverRows = [episodeRequest];
      mockPlex.canQueryLive.mockResolvedValue(true);
      mockPlex.getTVShowAvailability.mockResolvedValue({
        isAvailable: true,
        showKey: 'show-rk',
        availableSeasons: { 1: { availableEpisodes: {} } },
      } as never);

      const result = await createAvailabilityCheckService(pool).checkAndUpdateAllRequestsWithDetails(
        ['pending'],
        'Manual Plex Check'
      );

      expect(mockEpisodeSyncLookup).not.toHaveBeenCalled();
      expect(result.results[0].status).toBe('not_found');
    });
  });
});
