/// <reference types="jest" />

/**
 * GET /api/search must find brand-new releases nobody has rated yet.
 *
 * The route used to require vote_average > 0, so a documentary two weeks past
 * release with 0 TMDB votes ("Drink Coffee, Talk Fast", TMDB 1535652) never
 * appeared, even when searched by its exact title. It now uses
 * passesRatingGate: rated OR has a poster. Posterless, unrated stubs still drop.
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
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: {
    getTmdbApiKey: jest.fn(),
    getMinForeignVoteCount: jest.fn(),
    getMinForeignTvVoteCount: jest.fn(),
  },
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true, default: { shouldFilterAdultContent: jest.fn() },
}));
jest.mock('../../../admin/services/auditLogService', () => ({
  __esModule: true, default: { logEventDirect: jest.fn(), extractRequestContext: jest.fn() },
}));
jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true, default: { isMovieAvailable: jest.fn(), isTVShowAvailable: jest.fn() },
}));
jest.mock('../../../../shared/utils/blockedContentFilter', () => ({ filterBlockedMovies: jest.fn() }));
jest.mock('../../../../shared/utils/concurrency', () => ({ processWithConcurrencyLimit: jest.fn() }));

import { pool } from '../../../../shared/database/db';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import configHelper from '../../../../shared/utils/configHelper';
import settingsService from '../../../admin/services/settingsService';
import plexSearchService from '../../../plex/services/plexSearchService';
import { filterBlockedMovies } from '../../../../shared/utils/blockedContentFilter';
import { processWithConcurrencyLimit } from '../../../../shared/utils/concurrency';
import searchRouter from '../search';

const mockTmdbGet = tmdbGet as jest.MockedFunction<typeof tmdbGet>;

const app = express();
app.use(searchRouter);

const movie = (overrides: Record<string, unknown>) => ({
  overview: '', backdrop_path: null, genre_ids: [], popularity: 1,
  original_language: 'en', adult: false, release_date: '2026-11-13',
  vote_average: 0, vote_count: 0, poster_path: null,
  ...overrides,
});
const show = (overrides: Record<string, unknown>) => ({
  overview: '', backdrop_path: null, genre_ids: [], popularity: 1,
  original_language: 'en', origin_country: ['US'], original_name: '',
  first_air_date: '2026-11-01', vote_average: 0, vote_count: 0, poster_path: null,
  ...overrides,
});

function stubTmdb(movies: unknown[], shows: unknown[]) {
  mockTmdbGet.mockImplementation(async (path: string) => {
    const results = path === '/search/movie' ? movies : path === '/search/tv' ? shows : [];
    return { data: { results, total_pages: 1, total_results: results.length } } as never;
  });
}

beforeEach(() => {
  // resetMocks: true in jest.config, so implementations are declared here.
  (configHelper.getTmdbApiKey as jest.Mock).mockResolvedValue('test-key');
  (configHelper.getMinForeignVoteCount as jest.Mock).mockResolvedValue(1000);
  (configHelper.getMinForeignTvVoteCount as jest.Mock).mockResolvedValue(200);
  (settingsService.shouldFilterAdultContent as jest.Mock).mockResolvedValue(true);
  (pool.query as jest.Mock).mockResolvedValue({ rows: [] });
  (plexSearchService.isMovieAvailable as jest.Mock).mockResolvedValue(false);
  (plexSearchService.isTVShowAvailable as jest.Mock).mockResolvedValue(false);
  (filterBlockedMovies as jest.Mock).mockImplementation(async (items: unknown[]) => items);
  (processWithConcurrencyLimit as jest.Mock).mockImplementation(
    async (items: unknown[], fn: (item: unknown) => Promise<unknown>) => Promise.all(items.map(fn)),
  );
});

describe('GET /api/search rating gate', () => {
  it('returns an unrated new release that has a poster', async () => {
    stubTmdb([
      movie({
        id: 1535652,
        title: 'Drink Coffee, Talk Fast: A Documentary About Gilmore Girls',
        poster_path: '/fIuc0YcNxWr3FKaPtfqMHUmKPD.jpg',
      }),
    ], []);

    const res = await request(app).get('/').query({ query: 'Drink coffee, talk fast' });

    expect(res.status).toBe(200);
    expect(res.body.results.map((r: { id: number }) => r.id)).toEqual([1535652]);
  });

  it('still drops unrated, posterless stubs for both movies and TV', async () => {
    stubTmdb(
      [movie({ id: 1, title: 'Stub movie' }), movie({ id: 2, title: 'Rated movie', vote_average: 6.5 })],
      [show({ id: 3, name: 'Stub show' }), show({ id: 4, name: 'New show', poster_path: '/p.jpg' })],
    );

    const res = await request(app).get('/').query({ query: 'anything' });

    expect(res.status).toBe(200);
    expect(res.body.results.map((r: { id: number }) => r.id).sort()).toEqual([2, 4]);
  });
});
