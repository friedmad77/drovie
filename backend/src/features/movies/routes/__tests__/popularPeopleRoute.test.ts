/// <reference types="jest" />

/**
 * Route-level tests for GET /api/movies/person/popular.
 *
 * Two behaviours are pinned here because both are easy to regress silently:
 *  - the conditional auth gate on the cache-bypassing forms (`?refresh=true`
 *    and any `?page>1`), while anonymous reads of the cached page-1 shelf keep
 *    working — PlexDrop fetches this path with `authenticated: false`;
 *  - upstream TMDB failures going through handleExternalAPIError, so a 429
 *    stays a 429 with a Retry-After header instead of collapsing to a 500.
 *
 * The parsePopularPeopleQuery block matters more than it looks: the gate and
 * the handler share that one parser precisely so they cannot disagree about
 * what a request asked for.
 */

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));

// Stand-in for the real authenticateToken: 401s without a bearer token,
// passes with one. The unit under test is the WIRING (is it applied only for
// refresh?), not JWT verification itself.
jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (req: Request & { user?: unknown }, res: Response, next: NextFunction) => {
    if (!req.headers.authorization) return res.status(401).json({ error: 'Access token required' });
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

jest.mock('../../services/popularPeopleService', () => ({
  __esModule: true,
  getQualityPopularPeople: jest.fn(),
}));

jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: { getTmdbApiKey: jest.fn() },
  DEFAULT_MIN_FOREIGN_VOTE_COUNT: 1000,
  DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT: 200,
}));

// Heavy collaborators the router imports but this route never touches.
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../../shared/tmdb/movieDetails', () => ({ fetchMovieWithContentRating: jest.fn() }));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true, default: { getSetting: jest.fn(), getAllSettings: jest.fn() },
}));
jest.mock('../../../admin/services/auditLogService', () => ({ __esModule: true, default: { logEvent: jest.fn() } }));
jest.mock('../../services/movieCacheService', () => ({
  __esModule: true,
  default: { apiCacheService: { getCachedResponse: jest.fn(), setCachedResponse: jest.fn() } },
}));
jest.mock('../../services/rottenTomatoesService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/movieEnrichmentService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../plex/services/plexSearchService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/personCacheService', () => ({
  __esModule: true, default: {}, PersonIncludeType: {},
}));

import { getQualityPopularPeople } from '../../services/popularPeopleService';
import configHelper from '../../../../shared/utils/configHelper';
import searchRouter, { parsePopularPeopleQuery } from '../search';

const mockGetPeople = getQualityPopularPeople as jest.MockedFunction<typeof getQualityPopularPeople>;
const mockConfig = configHelper as jest.Mocked<typeof configHelper>;

const app = express();
app.use(searchRouter);

const shelf = [
  { id: 1, name: 'A', profile_path: '/a.jpg', known_for_department: 'Acting', popularity: 9, known_for: [] },
];

beforeEach(() => {
  // jest.config sets resetMocks: true, so implementations must be (re)declared
  // here rather than in the jest.mock factories above.
  mockConfig.getTmdbApiKey.mockResolvedValue('test-key');
  mockGetPeople.mockResolvedValue(shelf as never);
});

describe('GET /person/popular — refresh auth gate', () => {
  it('serves the cached shelf anonymously (no token needed)', async () => {
    const res = await request(app).get('/person/popular');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(mockGetPeople).toHaveBeenCalledWith({ page: 1, forceRefresh: false });
  });

  it('rejects an anonymous cache-bypassing refresh', async () => {
    const res = await request(app).get('/person/popular?refresh=true');

    expect(res.status).toBe(401);
    expect(mockGetPeople).not.toHaveBeenCalled();
  });

  it('allows refresh with a bearer token', async () => {
    const res = await request(app)
      .get('/person/popular?refresh=true')
      .set('Authorization', 'Bearer token');

    expect(res.status).toBe(200);
    expect(mockGetPeople).toHaveBeenCalledWith({ page: 1, forceRefresh: true });
  });

  it('rejects an anonymous request for an uncached page', async () => {
    // Only page 1 is cached, so page>1 is the same 5-page TMDB fan-out that
    // refresh=true triggers — and was the larger hole, since pages 2-50 were
    // reachable anonymously without any cache to absorb repeats.
    const res = await request(app).get('/person/popular?page=2');

    expect(res.status).toBe(401);
    expect(mockGetPeople).not.toHaveBeenCalled();
  });

  it('allows an uncached page with a bearer token', async () => {
    const res = await request(app)
      .get('/person/popular?page=2')
      .set('Authorization', 'Bearer token');

    expect(res.status).toBe(200);
    expect(mockGetPeople).toHaveBeenCalledWith({ page: 2, forceRefresh: false });
  });

  it('does not 500 on a query value that is not primitive-convertible', async () => {
    // qs turns ?page[toString]=2 into { toString: '2' } — an object whose own
    // toString is a STRING, so `String(value)` throws "Cannot convert object to
    // primitive value". That threw inside the pre-auth middleware: an
    // unauthenticated 500 plus a Sentry event, repeatable at the rate limit.
    // Reproduced against the running dev server before the fix.
    const res = await request(app).get('/person/popular?page[toString]=2');

    expect(res.status).toBe(200);
    expect(mockGetPeople).toHaveBeenCalledWith({ page: 1, forceRefresh: false });
  });

  it.each([
    ['?page=1', 1],
    ['?page=abc', 1],
    ['?page=0', 1],
    ['?page=-5', 1],
    ['?page=', 1],
    ['?page[a]=2', 1],
    ['?page[toString]=2', 1],
  ])(
    'serves %s anonymously — it resolves to the cached page 1',
    async (query, expectedPage) => {
      const res = await request(app).get(`/person/popular${query}`);

      expect(res.status).toBe(200);
      expect(mockGetPeople).toHaveBeenCalledWith({ page: expectedPage, forceRefresh: false });
    }
  );

  it('gates the array form ?page=2&page=1, which the handler reads as page 2', async () => {
    // qs yields ['2','1']; String() makes "2,1" and parseInt takes 2. The gate
    // and the handler share one parser, so they cannot disagree about that.
    const anon = await request(app).get('/person/popular?page=2&page=1');
    expect(anon.status).toBe(401);

    const authed = await request(app)
      .get('/person/popular?page=2&page=1')
      .set('Authorization', 'Bearer token');
    expect(authed.status).toBe(200);
    expect(mockGetPeople).toHaveBeenCalledWith({ page: 2, forceRefresh: false });
  });

  it('clamps an out-of-range page rather than passing it through', async () => {
    const res = await request(app)
      .get('/person/popular?page=99999')
      .set('Authorization', 'Bearer token');

    expect(res.status).toBe(200);
    expect(mockGetPeople).toHaveBeenCalledWith({ page: 50, forceRefresh: false });
  });
});

describe('parsePopularPeopleQuery', () => {
  // The gate and the handler both call this. If they ever stop agreeing, the
  // handler could bypass the cache on a request the gate let through anonymously.
  it.each([
    [{}, { page: 1, forceRefresh: false, bypassesCache: false }],
    [{ page: '1' }, { page: 1, forceRefresh: false, bypassesCache: false }],
    [{ page: 'abc' }, { page: 1, forceRefresh: false, bypassesCache: false }],
    [{ page: '0' }, { page: 1, forceRefresh: false, bypassesCache: false }],
    [{ page: '2' }, { page: 2, forceRefresh: false, bypassesCache: true }],
    [{ page: '99999' }, { page: 50, forceRefresh: false, bypassesCache: true }],
    [{ refresh: 'true' }, { page: 1, forceRefresh: true, bypassesCache: true }],
    [{ refresh: 'TRUE' }, { page: 1, forceRefresh: false, bypassesCache: false }],
    [{ refresh: '1' }, { page: 1, forceRefresh: false, bypassesCache: false }],
    [{ refresh: ['true', 'false'] }, { page: 1, forceRefresh: false, bypassesCache: false }],
  ])('parses %j', (query, expected) => {
    expect(parsePopularPeopleQuery({ query: query as Record<string, unknown> })).toEqual(expected);
  });
});

describe('GET /person/popular — upstream error mapping', () => {
  it('maps a TMDB 429 to 429 with a Retry-After header', async () => {
    mockGetPeople.mockRejectedValue(
      Object.assign(new Error('rate limited'), {
        response: { status: 429, headers: { 'retry-after': '7' } },
      })
    );

    const res = await request(app).get('/person/popular');

    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBe('7');
  });

  it('maps a TMDB 5xx to 503 rather than 500', async () => {
    mockGetPeople.mockRejectedValue(
      Object.assign(new Error('upstream down'), { response: { status: 502 } })
    );

    const res = await request(app).get('/person/popular');

    expect(res.status).toBe(503);
  });
});
