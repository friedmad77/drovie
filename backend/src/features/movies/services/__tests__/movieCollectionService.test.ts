/**
 * Franchise entries on the Related Movies shelf (movieCollectionService).
 *
 * Trakt /related and TMDB /similar don't reliably return a film's sequels and
 * prequels (Dune: Part Three's shelf had no other Dune film), so the routes
 * put the film's TMDB collection first. These tests pin the ordering, the
 * dedup, the "no collection" cache entry, and that a TMDB failure yields an
 * empty list rather than breaking the shelf.
 */

import {
  getCollectionParts,
  mergeCollectionFirst,
  orderCollectionParts,
  COLLECTION_CACHE_TYPE,
  MAX_COLLECTION_PARTS,
} from '../movieCollectionService';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import { fetchMovieWithContentRating } from '../../../../shared/tmdb/movieDetails';
import rottenTomatoesService from '../rottenTomatoesService';
import movieCacheService from '../movieCacheService';

jest.mock('../../../../shared/tmdb/tmdbClient');
jest.mock('../../../../shared/tmdb/movieDetails');
jest.mock('../rottenTomatoesService', () => ({
  __esModule: true,
  default: { fetchRatingsCacheOnly: jest.fn() },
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

let getCachedResponse: jest.SpyInstance;
let setCachedResponse: jest.SpyInstance;

// Dune (2021) = 438631, Part Two = 693134, Part Three = 1170608 (unreleased, no date yet)
const DUNE = { id: 438631, title: 'Dune', release_date: '2021-09-15' };
const DUNE_2 = { id: 693134, title: 'Dune: Part Two', release_date: '2024-02-27' };
const DUNE_3 = { id: 1170608, title: 'Dune: Part Three', release_date: '' };

/** Route tmdbGet by path: the movie's details, then its collection. */
function stubTmdb(collectionId: number | null, parts: object[]) {
  mockTmdbGet.mockImplementation((async (path: string) => {
    if (path.startsWith('/movie/')) {
      return { data: { belongs_to_collection: collectionId ? { id: collectionId } : null } };
    }
    if (path === `/collection/${collectionId}`) return { data: { parts } };
    throw new Error(`unexpected path ${path}`);
  }) as never);
}

beforeEach(() => {
  getCachedResponse = jest
    .spyOn(movieCacheService.apiCacheService, 'getCachedResponse')
    .mockResolvedValue(null);
  setCachedResponse = jest
    .spyOn(movieCacheService.apiCacheService, 'setCachedResponse')
    .mockResolvedValue(undefined);
  mockDetails.mockImplementation(async (id) => ({
    data: {},
    imdbId: `tt${id}`,
    contentRating: 'PG-13',
  }));
  mockRT.mockResolvedValue({ critics_score: 90 });
});

describe('orderCollectionParts', () => {
  it('orders by release date, oldest first, undated last, and drops the current movie', () => {
    const ordered = orderCollectionParts([DUNE_3, DUNE_2, DUNE], DUNE_2.id);
    expect(ordered.map(m => m.id)).toEqual([DUNE.id, DUNE_3.id]);
  });

  it(`caps the list at ${MAX_COLLECTION_PARTS} entries`, () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      release_date: `19${String(50 + i).padStart(2, '0')}-01-01`,
    }));
    const ordered = orderCollectionParts(many, 999);
    expect(ordered).toHaveLength(MAX_COLLECTION_PARTS);
    expect(ordered[0].id).toBe(1);
  });
});

describe('mergeCollectionFirst', () => {
  it('puts franchise entries first, drops duplicates and the current movie', () => {
    const related = [{ id: 10 }, { id: DUNE.id }, { id: 11 }, { id: DUNE_3.id }];
    const merged = mergeCollectionFirst([{ id: DUNE.id }, { id: DUNE_2.id }], related, DUNE_3.id);
    expect(merged.map(m => m.id)).toEqual([DUNE.id, DUNE_2.id, 10, 11]);
  });

  it('returns the related list unchanged when there are no franchise entries', () => {
    const related = [{ id: 1 }, { id: 2 }];
    expect(mergeCollectionFirst([], related, 99)).toEqual(related);
  });
});

describe('getCollectionParts', () => {
  it("returns the other films in the movie's collection, enriched, in release order", async () => {
    stubTmdb(726871, [DUNE_2, DUNE, DUNE_3]);

    const parts = await getCollectionParts(DUNE_3.id, 'key');

    expect(parts.map(p => p.title)).toEqual(['Dune', 'Dune: Part Two']);
    expect(parts[0]).toMatchObject({
      id: DUNE.id,
      imdb_id: `tt${DUNE.id}`,
      content_rating: 'PG-13',
      rotten_tomatoes: { critics_score: 90 },
    });
    // Plex availability is refreshed by the routes at serve time, never cached.
    expect(parts[0]).not.toHaveProperty('isAvailableOnPlex');
    expect(setCachedResponse).toHaveBeenCalledWith(
      COLLECTION_CACHE_TYPE,
      { collectionId: 726871, parts },
      DUNE_3.id,
    );
  });

  it('caches the "no collection" answer so standalone films cost one DB read next time', async () => {
    stubTmdb(null, []);

    expect(await getCollectionParts(550, 'key')).toEqual([]);
    expect(mockTmdbGet).toHaveBeenCalledTimes(1); // details only, no /collection call
    expect(setCachedResponse).toHaveBeenCalledWith(
      COLLECTION_CACHE_TYPE,
      { collectionId: null, parts: [] },
      550,
    );
  });

  it('serves from cache without calling TMDB', async () => {
    const cachedParts = [{ id: DUNE.id, title: 'Dune' }];
    getCachedResponse.mockResolvedValue({ collectionId: 726871, parts: cachedParts });

    expect(await getCollectionParts(DUNE_2.id, 'key')).toEqual(cachedParts);
    expect(mockTmdbGet).not.toHaveBeenCalled();
  });

  it('keeps a part whose detail lookup fails, just without ratings', async () => {
    stubTmdb(726871, [DUNE, DUNE_2]);
    mockDetails.mockRejectedValue(new Error('429'));

    const parts = await getCollectionParts(DUNE_3.id, 'key');

    expect(parts.map(p => p.id)).toEqual([DUNE.id, DUNE_2.id]);
    expect(parts[0].content_rating).toBeUndefined();
  });

  it('returns [] and caches nothing when TMDB fails, so the next view retries', async () => {
    mockTmdbGet.mockRejectedValue(new Error('timeout'));

    expect(await getCollectionParts(DUNE_3.id, 'key')).toEqual([]);
    expect(setCachedResponse).not.toHaveBeenCalled();
  });

  it('ignores a non-numeric movie id without calling TMDB', async () => {
    expect(await getCollectionParts(Number('abc'), 'key')).toEqual([]);
    expect(mockTmdbGet).not.toHaveBeenCalled();
  });
});
