/// <reference types="jest" />

/**
 * Route-level tests for GET /api/movies/:id/universe.
 *
 * The service picks the shelf (movieUniverseService.test.ts); this pins what
 * the route adds: the current movie is left out, Plex availability comes from
 * the synced library table plus overrides (no live Plex search), blocked
 * titles are removed, and every failure is `{ shelf: null }`, never an error,
 * so the details page can't break on an optional shelf.
 */

import express from 'express';
import request from 'supertest';

jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));
jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: { getTmdbApiKey: jest.fn(), getMinForeignVoteCount: jest.fn(), getMinForeignTvVoteCount: jest.fn() },
  DEFAULT_MIN_FOREIGN_VOTE_COUNT: 1000,
  DEFAULT_MIN_FOREIGN_TV_VOTE_COUNT: 200,
}));
jest.mock('../../services/movieUniverseService', () => ({ __esModule: true, getUniverseShelf: jest.fn() }));

// Heavy collaborators the router imports but this route never touches.
jest.mock('../../../../shared/trakt/traktClient', () => ({ traktGet: jest.fn() }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../../shared/tmdb/movieDetails', () => ({ fetchMovieWithContentRating: jest.fn() }));
jest.mock('../../../admin/services/settingsService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/movieCacheService', () => ({
  __esModule: true,
  default: { apiCacheService: { getCachedResponse: jest.fn(), setCachedResponse: jest.fn() } },
}));
jest.mock('../../services/rottenTomatoesService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/movieEnrichmentService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/movieCollectionService', () => ({
  __esModule: true, getCollectionParts: jest.fn(), mergeCollectionFirst: jest.fn(),
}));
// Any live Plex search would blow up here: the route must not use it.
jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { isMovieAvailable: () => { throw new Error('live Plex search must not be used'); } },
}));

import { pool } from '../../../../shared/database/db';
import configHelper from '../../../../shared/utils/configHelper';
import { getUniverseShelf } from '../../services/movieUniverseService';
import discoveryRouter from '../discovery';

const mockQuery = pool.query as jest.Mock;
const mockConfig = configHelper as jest.Mocked<typeof configHelper>;
const mockShelf = getUniverseShelf as jest.MockedFunction<typeof getUniverseShelf>;

const app = express();
app.use(discoveryRouter);

const film = (id: number, title: string) => ({
  id, title, overview: '', poster_path: null, release_date: '2010-01-01',
  vote_average: 7, genre_ids: [], original_language: 'en',
});

/** Rows each table returns, keyed by a substring of the SQL. */
let tables: { overrides: object[]; library: object[]; blocked: object[] };

beforeEach(() => {
  tables = { overrides: [], library: [], blocked: [] };
  mockConfig.getTmdbApiKey.mockResolvedValue('test-key');
  mockConfig.getMinForeignVoteCount.mockResolvedValue(1000);
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM plex_availability')) return { rows: tables.overrides };
    if (sql.includes('FROM plex_movies')) return { rows: tables.library };
    if (sql.includes('FROM blocked_movies')) return { rows: tables.blocked };
    throw new Error(`unexpected SQL ${sql}`);
  });
});

describe('GET /:id/universe', () => {
  it('returns the shelf without the current movie, with Plex status from the library table', async () => {
    mockShelf.mockResolvedValue({
      kind: 'universe',
      title: 'Marvel Cinematic Universe',
      movies: [film(1, 'Iron Man'), film(2, 'Endgame'), film(3, 'Thor'), film(4, 'Hulk')],
    });
    tables.library = [{ tmdb_id: 1, plex_rating_key: '101' }, { tmdb_id: 4, plex_rating_key: '104' }];
    // Override says Hulk is NOT available despite being in the library table.
    tables.overrides = [{ tmdb_id: 4, is_available: false }];

    const res = await request(app).get('/2/universe');

    expect(res.status).toBe(200);
    expect(res.body.shelf.title).toBe('Marvel Cinematic Universe');
    expect(res.body.shelf.kind).toBe('universe');
    const byId = Object.fromEntries(res.body.shelf.results.map((m: { id: number }) => [m.id, m]));
    expect(Object.keys(byId)).toEqual(['1', '3', '4']);
    expect(byId[1]).toMatchObject({ isAvailableOnPlex: true, isManualOverride: false, ratingKey: '101' });
    expect(byId[3]).toMatchObject({ isAvailableOnPlex: false, isManualOverride: false });
    expect(byId[4]).toMatchObject({ isAvailableOnPlex: false, isManualOverride: true });
  });

  it('removes blocked titles', async () => {
    mockShelf.mockResolvedValue({ kind: 'studio', title: 'More from Pixar', movies: [film(1, 'Up'), film(5, 'Cars')] });
    tables.blocked = [{ tmdb_id: 5 }];

    const res = await request(app).get('/9/universe');

    expect(res.body.shelf.results.map((m: { id: number }) => m.id)).toEqual([1]);
  });

  it('returns { shelf: null } when the movie matches nothing', async () => {
    mockShelf.mockResolvedValue(null);

    const res = await request(app).get('/550/universe');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ shelf: null });
  });

  it('returns { shelf: null } when only the current movie is on the shelf', async () => {
    mockShelf.mockResolvedValue({ kind: 'universe', title: 'MonsterVerse', movies: [film(7, 'Godzilla')] });

    const res = await request(app).get('/7/universe');

    expect(res.body).toEqual({ shelf: null });
  });

  it('returns { shelf: null } instead of an error when a lookup throws', async () => {
    mockShelf.mockResolvedValue({ kind: 'studio', title: 'More from A24', movies: [film(1, 'Moonlight')] });
    mockQuery.mockRejectedValue(new Error('db down'));

    const res = await request(app).get('/2/universe');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ shelf: null });
  });

  it('rejects a non-numeric id', async () => {
    const res = await request(app).get('/abc/universe');

    expect(res.status).toBe(400);
    expect(mockShelf).not.toHaveBeenCalled();
  });
});
