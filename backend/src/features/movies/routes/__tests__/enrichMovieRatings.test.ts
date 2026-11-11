/// <reference types="jest" />

/**
 * Route-level tests for GET /api/movies/enrich/:movieId.
 *
 * Pins the fact that enrichment returns the *live* TMDB `vote_average` and
 * `popularity`.
 *
 * Why this matters: `requests.vote_average` is a snapshot taken at request
 * creation (`requests.ts` INSERT, `movie.vote_average || 0`). A movie requested
 * before release genuinely has a TMDB rating of 0 at that moment, and nothing
 * else ever rewrites that column. The client card renders
 * `{...request.movie, ...enrichmentData}`, so enrichment is the *only* thing
 * that can repair the stale 0 — and it can only do that if it actually carries
 * the field. It didn't, which is why "Avengers: Doomsday" and friends showed no
 * TMDB rating on the pending-approvals / user-requests shelves indefinitely,
 * while the same film showed 7.6 on recently-added (that shelf reads TMDB live).
 *
 * Note the fields are asserted as *present and numeric* rather than merely
 * truthy: a genuine 0 (an unreleased film with no votes yet) must survive the
 * round trip as 0, not be dropped by `res.json` the way `undefined` is.
 */

import express from 'express';
import request from 'supertest';
import type { Request, Response, NextFunction } from 'express';

jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));

jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (req: Request & { user?: unknown }, _res: Response, next: NextFunction) => {
    req.user = { id: 1, username: 'tester', isAdmin: false };
    return next();
  },
  requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../../shared/tmdb/movieDetails', () => ({ fetchMovieWithContentRating: jest.fn() }));

jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: {
    getTmdbApiKey: jest.fn(),
    getOmdbApiKey: jest.fn(),
    getPlexServerUrl: jest.fn(),
    getPlexToken: jest.fn(),
  },
}));

jest.mock('../../services/movieCacheService', () => ({
  __esModule: true,
  default: {
    apiCacheService: {
      getCachedResponse: jest.fn(),
      setCachedResponse: jest.fn(),
      getCachedResponseWithStatus: jest.fn(),
    },
    getCachedTMDBMovie: jest.fn(),
    getCachedTMDBSearch: jest.fn(),
    cacheTMDBMovie: jest.fn(),
    cacheTMDBSearch: jest.fn(),
  },
}));

// Collaborators the enrich handler touches but whose behaviour is not under test.
jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { isMovieAvailable: jest.fn() },
}));
jest.mock('../../../plex/services/plexLibraryService', () => ({
  __esModule: true,
  default: { getLibraries: jest.fn() },
}));
jest.mock('../../services/rottenTomatoesService', () => ({
  __esModule: true,
  default: { fetchRatings: jest.fn(), fetchRatingsCacheOnly: jest.fn() },
}));
jest.mock('../../services/movieEnrichmentService', () => ({
  __esModule: true,
  default: { updateDownloadingRequestsIfAvailable: jest.fn() },
}));
jest.mock('../../services/movieWatchStatusService', () => ({
  __esModule: true,
  default: { getMovieWatchStatus: jest.fn() },
}));
jest.mock('../../services/backdropColorService', () => ({
  __esModule: true,
  default: { getColors: jest.fn() },
}));
jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: { getMovieImages: jest.fn() },
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn(), getAllSettings: jest.fn() },
}));
jest.mock('../../../admin/services/auditLogService', () => ({
  __esModule: true,
  default: { logEvent: jest.fn() },
}));
jest.mock('youtube-dl-exec', () => ({ __esModule: true, default: jest.fn() }));

import { pool } from '../../../../shared/database/db';
import configHelper from '../../../../shared/utils/configHelper';
import movieCacheService from '../../services/movieCacheService';
import plexSearchService from '../../../plex/services/plexSearchService';
import backdropColorService from '../../services/backdropColorService';
import fanartService from '../../../external-services/services/fanartService';
import movieEnrichmentService from '../../services/movieEnrichmentService';
import detailsRouter from '../details';

const mockPool = pool as unknown as { query: jest.Mock };
const mockConfig = configHelper as jest.Mocked<typeof configHelper>;
const mockCache = movieCacheService as unknown as {
  getCachedTMDBMovie: jest.Mock;
  getCachedTMDBSearch: jest.Mock;
  cacheTMDBMovie: jest.Mock;
  cacheTMDBSearch: jest.Mock;
};

const app = express();
app.use(detailsRouter);

/** A TMDB movie payload as `movieCacheService.getCachedTMDBMovie` would return it. */
const tmdbMovie = (overrides: Record<string, unknown> = {}) => ({
  id: 1612018,
  title: 'Jackass: Best and Last',
  imdb_id: 'tt39316472',
  release_date: '2026-06-20',
  backdrop_path: null,
  vote_average: 7.6,
  popularity: 42.5,
  ...overrides,
});

beforeEach(() => {
  // jest.config sets resetMocks: true — implementations belong here, not in
  // the jest.mock factories above.
  mockConfig.getTmdbApiKey.mockResolvedValue('test-key');
  mockConfig.getPlexServerUrl.mockResolvedValue('');
  mockConfig.getPlexToken.mockResolvedValue('');

  // No plex_availability override row, no plex_movies row.
  mockPool.query.mockResolvedValue({ rows: [] });

  mockCache.getCachedTMDBSearch.mockReturnValue({ results: [] });
  (plexSearchService.isMovieAvailable as jest.Mock).mockResolvedValue(false);
  (backdropColorService.getColors as jest.Mock).mockResolvedValue(null);
  (fanartService.getMovieImages as jest.Mock).mockResolvedValue(null);
  (movieEnrichmentService.updateDownloadingRequestsIfAvailable as jest.Mock).mockResolvedValue(undefined);
});

describe('GET /enrich/:movieId — TMDB rating refresh', () => {
  it('returns the live TMDB vote_average so a stale stored 0 can be repaired', async () => {
    mockCache.getCachedTMDBMovie.mockReturnValue(tmdbMovie());

    const res = await request(app).get('/enrich/1612018');

    expect(res.status).toBe(200);
    expect(res.body.vote_average).toBe(7.6);
  });

  it('returns popularity alongside the rating', async () => {
    mockCache.getCachedTMDBMovie.mockReturnValue(tmdbMovie());

    const res = await request(app).get('/enrich/1612018');

    expect(res.status).toBe(200);
    expect(res.body.popularity).toBe(42.5);
  });

  it('emits a genuine 0 as 0 rather than dropping the key', async () => {
    // An unreleased film really does have vote_average 0. That must round-trip
    // as a number — `res.json` strips `undefined`, and a missing key would let
    // the client's spread fall back to the stale stored value.
    mockCache.getCachedTMDBMovie.mockReturnValue(
      tmdbMovie({ id: 1003596, title: 'Avengers: Doomsday', vote_average: 0, popularity: 0 })
    );

    const res = await request(app).get('/enrich/1003596');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('vote_average', 0);
    expect(res.body).toHaveProperty('popularity', 0);
  });
});
