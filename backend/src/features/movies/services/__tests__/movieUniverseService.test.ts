/**
 * Universe / studio shelf (movieUniverseService).
 *
 * Pins: universes win over studios, list order is precedence, shorts and
 * documentaries stay out, the per-movie match and per-shelf film list are
 * cached separately (so every MCU film shares one list), and a TMDB failure
 * means "no shelf" rather than an error.
 */

import {
  getUniverseShelf,
  isFeatureFilm,
  matchShelf,
  MATCH_CACHE_TYPE,
  SHELF_CACHE_TYPE,
} from '../movieUniverseService';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import { fetchMovieWithContentRating } from '../../../../shared/tmdb/movieDetails';
import rottenTomatoesService from '../rottenTomatoesService';
import settingsService from '../../../admin/services/settingsService';
import movieCacheService from '../movieCacheService';

jest.mock('../../../../shared/tmdb/tmdbClient');
jest.mock('../../../../shared/tmdb/movieDetails');
jest.mock('../rottenTomatoesService', () => ({
  __esModule: true,
  default: { fetchRatingsCacheOnly: jest.fn() },
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { shouldFilterAdultContent: jest.fn() },
}));
jest.mock('../../../../utils/logger', () => {
  const fake = {
    warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  };
  return { __esModule: true, createServiceLogger: () => fake };
});

const mockTmdbGet = tmdbGet as jest.MockedFunction<typeof tmdbGet>;
const mockDetails = fetchMovieWithContentRating as jest.MockedFunction<typeof fetchMovieWithContentRating>;
const mockRT = rottenTomatoesService.fetchRatingsCacheOnly as jest.Mock;
const mockAdult = settingsService.shouldFilterAdultContent as jest.Mock;

let getCachedResponse: jest.SpyInstance;
let setCachedResponse: jest.SpyInstance;

const MCU = 180547;
const MARVEL_STUDIOS = 420;
const PIXAR = 3;
const DISNEY_PICTURES = 2; // deliberately not on the studio list

const ENDGAME = 299534;

/** Runtimes by TMDB id for the detail lookup; default is a feature film. */
let runtimes: Record<number, number | undefined>;

beforeEach(() => {
  runtimes = {};
  getCachedResponse = jest
    .spyOn(movieCacheService.apiCacheService, 'getCachedResponse')
    .mockResolvedValue(null);
  setCachedResponse = jest
    .spyOn(movieCacheService.apiCacheService, 'setCachedResponse')
    .mockResolvedValue(undefined);
  mockAdult.mockResolvedValue(true);
  mockRT.mockResolvedValue(undefined);
  mockDetails.mockImplementation(async (id) => ({
    data: { runtime: id in runtimes ? runtimes[Number(id)] : 120 },
    imdbId: `tt${id}`,
    contentRating: 'PG-13',
  }));
});

/** Stub the movie's detail call and one or more discover pages. */
function stubTmdb(opts: {
  keywords?: number[];
  companies?: number[];
  pages?: { id: number; title: string; release_date?: string }[][];
}) {
  const pages = opts.pages ?? [[]];
  mockTmdbGet.mockImplementation((async (path: string, config?: { params?: Record<string, unknown> }) => {
    if (path.startsWith('/movie/')) {
      return {
        data: {
          keywords: { keywords: (opts.keywords ?? []).map(id => ({ id })) },
          production_companies: (opts.companies ?? []).map(id => ({ id })),
        },
      };
    }
    if (path === '/discover/movie') {
      const page = Number(config?.params?.page ?? 1);
      return { data: { results: pages[page - 1] ?? [], total_pages: pages.length } };
    }
    throw new Error(`unexpected path ${path}`);
  }) as never);
}

describe('matchShelf', () => {
  it('prefers a universe over a studio', () => {
    expect(matchShelf([MCU], [MARVEL_STUDIOS])?.title).toBe('Marvel Cinematic Universe');
  });

  it('falls back to a listed studio when no universe keyword matches', () => {
    expect(matchShelf([], [DISNEY_PICTURES, PIXAR])?.title).toBe('More from Pixar');
  });

  it('returns null for a movie with neither', () => {
    expect(matchShelf([1, 2, 3], [DISNEY_PICTURES])).toBeNull();
  });

  it('matches Fox Searchlight films to the Searchlight shelf', () => {
    expect(matchShelf([], [43])?.title).toBe('More from Searchlight Pictures');
  });
});

describe('isFeatureFilm', () => {
  it('drops shorts and dateless entries, keeps features and unannounced runtimes', () => {
    expect(isFeatureFilm({ release_date: '2008-04-30', runtime: 126 })).toBe(true);
    expect(isFeatureFilm({ release_date: '2011-09-13', runtime: 15 })).toBe(false); // One-Shot
    expect(isFeatureFilm({ release_date: '2026-12-18', runtime: 0 })).toBe(true); // upcoming
    expect(isFeatureFilm({ release_date: '2026-12-18' })).toBe(true);
    expect(isFeatureFilm({ release_date: '', runtime: 120 })).toBe(false);
  });
});

describe('getUniverseShelf', () => {
  it('builds a universe shelf in release order across pages, without shorts', async () => {
    runtimes[3] = 12;
    stubTmdb({
      keywords: [MCU],
      companies: [MARVEL_STUDIOS],
      pages: [
        [{ id: 1, title: 'Iron Man', release_date: '2008-04-30' }, { id: 2, title: 'Iron Man 2', release_date: '2010-04-28' }],
        [{ id: 3, title: 'A Funny Thing Happened…', release_date: '2011-10-25' }, { id: 4, title: 'Undated' }],
      ],
    });

    const shelf = await getUniverseShelf(ENDGAME, 'key');

    expect(shelf?.title).toBe('Marvel Cinematic Universe');
    expect(shelf?.kind).toBe('universe');
    expect(shelf?.movies.map(m => m.title)).toEqual(['Iron Man', 'Iron Man 2']);
    expect(shelf?.movies[0]).toMatchObject({ imdb_id: 'tt1', content_rating: 'PG-13' });

    const discoverCall = mockTmdbGet.mock.calls.find(([p]) => p === '/discover/movie');
    expect(discoverCall?.[1]?.params).toMatchObject({
      with_keywords: String(MCU),
      sort_by: 'primary_release_date.asc',
      without_genres: '99',
      include_adult: false,
    });
    expect(mockTmdbGet.mock.calls.filter(([p]) => p === '/discover/movie')).toHaveLength(2);
  });

  it('builds a studio shelf sorted by popularity with OR-ed company ids', async () => {
    stubTmdb({ companies: [43], pages: [[{ id: 7, title: 'Nomadland', release_date: '2021-01-29' }]] });

    const shelf = await getUniverseShelf(555, 'key');

    expect(shelf).toMatchObject({ kind: 'studio', title: 'More from Searchlight Pictures' });
    const discoverCall = mockTmdbGet.mock.calls.find(([p]) => p === '/discover/movie');
    expect(discoverCall?.[1]?.params).toMatchObject({
      with_companies: '127929|43',
      sort_by: 'popularity.desc',
    });
  });

  it('caches the match per movie and the film list per shelf', async () => {
    stubTmdb({ keywords: [MCU], pages: [[{ id: 1, title: 'Iron Man', release_date: '2008-04-30' }]] });

    const shelf = await getUniverseShelf(ENDGAME, 'key');

    expect(setCachedResponse).toHaveBeenCalledWith(MATCH_CACHE_TYPE, { key: 'kw-180547' }, ENDGAME);
    expect(setCachedResponse).toHaveBeenCalledWith(SHELF_CACHE_TYPE, shelf?.movies, 'kw-180547');
  });

  it('serves both from cache without calling TMDB', async () => {
    const cachedFilms = [{ id: 1, title: 'Iron Man' }];
    getCachedResponse.mockImplementation(async (type: string) =>
      type === MATCH_CACHE_TYPE ? { key: 'kw-180547' } : cachedFilms);

    const shelf = await getUniverseShelf(ENDGAME, 'key');

    expect(shelf).toEqual({ kind: 'universe', title: 'Marvel Cinematic Universe', movies: cachedFilms });
    expect(mockTmdbGet).not.toHaveBeenCalled();
  });

  it('caches "no shelf" for an unmatched movie and skips discover', async () => {
    stubTmdb({ keywords: [1], companies: [DISNEY_PICTURES] });

    expect(await getUniverseShelf(550, 'key')).toBeNull();
    expect(setCachedResponse).toHaveBeenCalledWith(MATCH_CACHE_TYPE, { key: null }, 550);
    expect(mockTmdbGet.mock.calls.some(([p]) => p === '/discover/movie')).toBe(false);
  });

  it('does not cache an empty film list', async () => {
    stubTmdb({ keywords: [MCU], pages: [[]] });

    const shelf = await getUniverseShelf(ENDGAME, 'key');

    expect(shelf?.movies).toEqual([]);
    expect(setCachedResponse).not.toHaveBeenCalledWith(SHELF_CACHE_TYPE, expect.anything(), expect.anything());
  });

  it('returns null and caches nothing when TMDB fails', async () => {
    mockTmdbGet.mockRejectedValue(new Error('timeout'));

    expect(await getUniverseShelf(ENDGAME, 'key')).toBeNull();
    expect(setCachedResponse).not.toHaveBeenCalled();
  });
});
