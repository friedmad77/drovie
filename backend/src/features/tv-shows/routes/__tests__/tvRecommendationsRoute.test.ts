/// <reference types="jest" />

/**
 * Route-level tests for GET /api/tv/:id/recommendations (Related Shows).
 *
 * tvFranchiseService picks the franchise (its own tests). This pins what the
 * route adds, on every source: franchise shows lead the shelf, the blocked
 * list and the foreign-language notability filter apply to cache hits and to
 * the TMDB fallback alike (both used to skip one or the other), and a failed
 * fallback still serves the franchise rather than a 500.
 */

import express from 'express';
import request from 'supertest';

const mockGetCached = jest.fn();
const mockSetCached = jest.fn();

jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));
jest.mock('../../../../shared/utils/configHelper', () => ({
  __esModule: true,
  default: {
    getTmdbApiKey: jest.fn(),
    getTraktClientId: jest.fn(),
    getMinForeignVoteCount: jest.fn(),
    getMinForeignTvVoteCount: jest.fn(),
  },
}));
jest.mock('../../../admin/services/apiResponseCacheService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    getCachedResponse: (...a: unknown[]) => mockGetCached(...a),
    setCachedResponse: (...a: unknown[]) => mockSetCached(...a),
  })),
}));
jest.mock('../../../../shared/trakt/traktClient', () => ({ traktGet: jest.fn() }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { isTVShowAvailable: jest.fn() },
}));
jest.mock('../../services/tvShowEnrichmentService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/tvFranchiseService', () => ({
  __esModule: true,
  getFranchiseShows: jest.fn(),
  mergeFranchiseFirst: jest.requireActual('../../services/tvFranchiseService').mergeFranchiseFirst,
}));

import { pool } from '../../../../shared/database/db';
import configHelper from '../../../../shared/utils/configHelper';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import plexSearchService from '../../../plex/services/plexSearchService';
import { getFranchiseShows } from '../../services/tvFranchiseService';
import tvDetailsRouter from '../tvDetails';

const mockQuery = pool.query as jest.Mock;
const mockConfig = configHelper as jest.Mocked<typeof configHelper>;
const mockTmdbGet = tmdbGet as jest.MockedFunction<typeof tmdbGet>;
const mockPlex = plexSearchService.isTVShowAvailable as jest.Mock;
const mockFranchise = getFranchiseShows as jest.MockedFunction<typeof getFranchiseShows>;

const app = express();
app.use(tvDetailsRouter);

const BREAKING_BAD = 1396;
const show = (id: number, name: string, extra: object = {}) => ({
  id, name, first_air_date: '2010-01-01', original_language: 'en', vote_count: 5000, ...extra,
});
const SAUL = show(60059, 'Better Call Saul', { first_air_date: '2015-02-08' });
const OZARK = show(69740, 'Ozark');
const NARCOS = show(63351, 'Narcos');
const OBSCURE_FOREIGN = show(999001, 'Obscure', { original_language: 'ko', vote_count: 3 });

let blockedIds: number[];

beforeEach(() => {
  jest.clearAllMocks();
  blockedIds = [];
  mockConfig.getTmdbApiKey.mockResolvedValue('tmdb-key');
  mockConfig.getTraktClientId.mockResolvedValue(null as never);
  mockConfig.getMinForeignTvVoteCount.mockResolvedValue(200);
  mockGetCached.mockResolvedValue(null);
  mockSetCached.mockResolvedValue(undefined);
  mockFranchise.mockResolvedValue([]);
  mockPlex.mockResolvedValue(false);
  mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes('blocked_media')) return { rows: blockedIds.map(tmdb_id => ({ tmdb_id })) };
    if (sql.includes('plex_availability')) {
      // Saul has a manual "on Plex" override.
      return { rows: params[0] === SAUL.id ? [{ is_available: true }] : [] };
    }
    return { rows: [] };
  });
});

const ids = (body: { results: Array<{ id: number }> }) => body.results.map(s => s.id);

describe('GET /:id/recommendations', () => {
  it('leads the cached Trakt shelf with the franchise, deduped, with Plex refreshed', async () => {
    mockGetCached.mockImplementation(async (type: string) =>
      type === 'related_tv_shows_enriched' ? [OZARK, SAUL, NARCOS] : null);
    mockFranchise.mockResolvedValue([SAUL]);

    const res = await request(app).get(`/${BREAKING_BAD}/recommendations`);

    expect(res.status).toBe(200);
    expect(res.body.source).toBe('trakt');
    expect(res.body.cached).toBe(true);
    expect(ids(res.body)).toEqual([SAUL.id, OZARK.id, NARCOS.id]);
    expect(res.body.results[0].isAvailableOnPlex).toBe(true);
    expect(mockFranchise).toHaveBeenCalledWith(BREAKING_BAD, 'tmdb-key');
  });

  it('applies the blocked list and notability filter to cache hits, franchise included', async () => {
    mockGetCached.mockImplementation(async (type: string) =>
      type === 'related_tv_shows_enriched' ? [OZARK, OBSCURE_FOREIGN, NARCOS] : null);
    mockFranchise.mockResolvedValue([SAUL]);
    blockedIds = [SAUL.id, NARCOS.id];

    const res = await request(app).get(`/${BREAKING_BAD}/recommendations`);

    expect(ids(res.body)).toEqual([OZARK.id]);
    expect(res.body.total_results).toBe(1);
  });

  it('uses the franchise and filters on the TMDB fallback, and checks Plex there too', async () => {
    mockTmdbGet.mockResolvedValue({ data: { results: [OBSCURE_FOREIGN, OZARK] } } as never);
    mockFranchise.mockResolvedValue([SAUL]);
    mockPlex.mockImplementation(async (name: string) => name === 'Ozark');

    const res = await request(app).get(`/${BREAKING_BAD}/recommendations`);

    expect(res.status).toBe(200);
    expect(res.body.source).toBe('tmdb');
    expect(mockTmdbGet).toHaveBeenCalledWith(`/tv/${BREAKING_BAD}/similar`, expect.anything());
    expect(ids(res.body)).toEqual([SAUL.id, OZARK.id]);
    // The fallback used to hard-code false for every show.
    expect(res.body.results[1].isAvailableOnPlex).toBe(true);
  });

  it('serves the franchise alone when the TMDB fallback fails', async () => {
    mockTmdbGet.mockRejectedValue(new Error('TMDB down'));
    mockFranchise.mockResolvedValue([SAUL]);

    const res = await request(app).get(`/${BREAKING_BAD}/recommendations`);

    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([SAUL.id]);
  });

  it('still answers 500 when the fallback fails and there is no franchise', async () => {
    mockTmdbGet.mockRejectedValue(new Error('TMDB down'));

    const res = await request(app).get(`/${BREAKING_BAD}/recommendations`);

    expect(res.status).toBe(500);
  });

  it('leaves the shelf unchanged for a show in no franchise', async () => {
    mockGetCached.mockImplementation(async (type: string) =>
      type === 'related_tv_shows_enriched' ? [OZARK, NARCOS] : null);

    const res = await request(app).get('/69740/recommendations');

    // Ozark is the show being viewed, so it drops out.
    expect(ids(res.body)).toEqual([NARCOS.id]);
  });
});
