jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../tasteProfileBuilder', () => ({
  __esModule: true,
  default: { resolveTitles: jest.fn() },
}));

jest.mock('../../../movies/services/tmdbCacheService', () => ({
  __esModule: true,
  default: { getOrFetchItems: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

import { pool } from '../../../../shared/database/db';
import tmdbCacheService from '../../../movies/services/tmdbCacheService';
import tasteProfileBuilder from '../tasteProfileBuilder';
import rateQueueService from '../rateQueueService';
import { parseSkips } from '../../routes/rateQueue';

const mockedQuery = pool.query as jest.Mock;
const mockedResolve = tasteProfileBuilder.resolveTitles as jest.Mock;
const mockedFetch = tmdbCacheService.getOrFetchItems as jest.Mock;

const ref = (tmdbId: number, mediaType: 'movie' | 'tv', posterPath: string | null = `/${tmdbId}.jpg`) => ({
  tmdbId, mediaType, title: `T${tmdbId}`, year: 2020, posterPath, genreIds: [], kinds: [],
});

describe('rateQueueService.getQueue', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedResolve.mockReset();
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue({ cached: new Map(), notFound: new Set() });
  });

  it('keeps watch order, drops untitled and posterless titles, and caps at the limit', async () => {
    mockedQuery.mockResolvedValue({
      rows: [
        { tmdb_id: 1, media_type: 'movie' },
        { tmdb_id: 2, media_type: 'tv' },
        { tmdb_id: 3, media_type: 'movie' },
        { tmdb_id: 4, media_type: 'movie' },
        { tmdb_id: 5, media_type: 'movie' },
      ],
    });
    mockedResolve.mockResolvedValue(new Map([
      ['movie:1', ref(1, 'movie')],
      ['tv:2', ref(2, 'tv')],
      // 3 has no cached metadata
      ['movie:4', ref(4, 'movie', null)],
      ['movie:5', ref(5, 'movie')],
    ]));

    const { items } = await rateQueueService.getQueue(7, 2);

    expect(items.map(i => `${i.mediaType}:${i.tmdbId}`)).toEqual(['movie:1', 'tv:2']);
    expect(items[0]).toEqual({ tmdbId: 1, mediaType: 'movie', title: 'T1', year: 2020, posterPath: '/1.jpg' });
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toMatch(/kind = 'watched'/);
    expect(sql).toMatch(/kind IN \('like', 'dislike'\)/);
    expect(params).toEqual([7, 4]);
  });

  it('removes titles the client skipped', async () => {
    mockedQuery.mockResolvedValue({
      rows: [{ tmdb_id: 1, media_type: 'movie' }, { tmdb_id: 2, media_type: 'movie' }],
    });
    mockedResolve.mockResolvedValue(new Map([['movie:2', ref(2, 'movie')]]));

    const { items } = await rateQueueService.getQueue(7, 12, new Set(['movie:1']));

    expect(mockedResolve).toHaveBeenCalledWith([{ tmdbId: 2, mediaType: 'movie' }]);
    expect(items.map(i => i.tmdbId)).toEqual([2]);
  });

  it('fills titles the detail caches lack from tmdb_cache / TMDB (PLX-341)', async () => {
    mockedQuery.mockResolvedValue({
      rows: [
        { tmdb_id: 1, media_type: 'tv' },
        { tmdb_id: 2, media_type: 'movie' },
        { tmdb_id: 3, media_type: 'movie' },
        { tmdb_id: 4, media_type: 'movie' },
      ],
    });
    mockedResolve.mockResolvedValue(new Map([['movie:2', ref(2, 'movie')]]));
    mockedFetch.mockResolvedValue({
      cached: new Map([
        ['tv_1', { tmdb_id: 1, media_type: 'tv', title: 'Show', poster_path: '/s.jpg', release_date: '2019-04-01' }],
        ['movie_3', { tmdb_id: 3, media_type: 'movie', title: 'NoPoster' }],
        ['movie_4', { tmdb_id: 4, media_type: 'movie', title: 'Film', poster_path: '/f.jpg' }],
      ]),
      notFound: new Set(),
    });

    const { items } = await rateQueueService.getQueue(7, 12);

    expect(mockedFetch).toHaveBeenCalledWith([
      { tmdb_id: 1, media_type: 'tv' },
      { tmdb_id: 3, media_type: 'movie' },
      { tmdb_id: 4, media_type: 'movie' },
    ]);
    expect(items).toEqual([
      { tmdbId: 1, mediaType: 'tv', title: 'Show', year: 2019, posterPath: '/s.jpg' },
      { tmdbId: 2, mediaType: 'movie', title: 'T2', year: 2020, posterPath: '/2.jpg' },
      { tmdbId: 4, mediaType: 'movie', title: 'Film', year: null, posterPath: '/f.jpg' },
    ]);
  });

  it('reads the year from a Date, as tmdb_cache rows come back from Postgres (PLX-344)', async () => {
    mockedQuery.mockResolvedValue({
      rows: [
        { tmdb_id: 1, media_type: 'movie' },
        { tmdb_id: 2, media_type: 'tv' },
        { tmdb_id: 3, media_type: 'movie' },
        { tmdb_id: 4, media_type: 'movie' },
      ],
    });
    mockedResolve.mockResolvedValue(new Map());
    mockedFetch.mockResolvedValue({
      cached: new Map([
        ['movie_1', { tmdb_id: 1, media_type: 'movie', title: 'A', poster_path: '/a.jpg', release_date: new Date(2023, 0, 1) }],
        ['tv_2', { tmdb_id: 2, media_type: 'tv', title: 'B', poster_path: '/b.jpg', release_date: new Date(2019, 11, 31) }],
        ['movie_3', { tmdb_id: 3, media_type: 'movie', title: 'C', poster_path: '/c.jpg', release_date: '2021-06-04' }],
        ['movie_4', { tmdb_id: 4, media_type: 'movie', title: 'D', poster_path: '/d.jpg', release_date: null }],
      ]),
      notFound: new Set(),
    });

    const { items } = await rateQueueService.getQueue(7, 12);

    expect(items.map(i => [i.tmdbId, i.year])).toEqual([[1, 2023], [2, 2019], [3, 2021], [4, null]]);
  });

  it('keeps the cached titles when the TMDB fallback throws', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ tmdb_id: 1, media_type: 'movie' }, { tmdb_id: 2, media_type: 'movie' }] });
    mockedResolve.mockResolvedValue(new Map([['movie:1', ref(1, 'movie')]]));
    mockedFetch.mockRejectedValue(new Error('TMDB down'));

    const { items } = await rateQueueService.getQueue(7, 12);

    expect(items.map(i => i.tmdbId)).toEqual([1]);
  });

  it('clamps the limit', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });
    mockedResolve.mockResolvedValue(new Map());
    await rateQueueService.getQueue(7, 500);
    expect(mockedQuery.mock.calls[0][1]).toEqual([7, 60]);
  });
});

describe('parseSkips', () => {
  it('keeps only well-formed movie/tv keys', () => {
    expect([...parseSkips('movie:1, tv:22,person:3,movie:x,,drop table')]).toEqual(['movie:1', 'tv:22']);
    expect(parseSkips(undefined).size).toBe(0);
    expect(parseSkips(['movie:1']).size).toBe(0);
  });
});
