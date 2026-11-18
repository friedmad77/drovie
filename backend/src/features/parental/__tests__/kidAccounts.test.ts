/**
 * Kid accounts (PLX-291): the rating scale, finding titles in a payload,
 * pruning them, and refusing requests. Ratings come from a fake lookup.
 */
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

const mockQuery = jest.fn();
jest.mock('../../../shared/database/db', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));

const ratings = new Map<string, string | null>();
jest.mock('../contentRatingService', () => ({
  refKey: (ref: { mediaType: string; tmdbId: number }) => `${ref.mediaType}-${ref.tmdbId}`,
  getContentRatings: (async (refs: Array<{ mediaType: string; tmdbId: number }>) => {
    const out = new Map<string, string | null>();
    for (const r of refs) {
      const key = `${r.mediaType}-${r.tmdbId}`;
      if (ratings.has(key)) out.set(key, ratings.get(key) ?? null);
    }
    return out;
  }),
}));

import { isAllowedUnderCap, isRatingCap, describeCap } from '../ratingScale';
import {
  assertRequestAllowedForCap,
  ContentRestrictedError,
  filterPayloadForCap,
  forgetViewerCap,
  getViewerCap,
  mediaRefOf,
} from '../kidContentFilter';

function setUser(row: { is_admin?: boolean; max_content_rating?: string | null } | null) {
  mockQuery.mockResolvedValue({ rows: row ? [{ is_admin: false, max_content_rating: null, ...row }] : [] });
}

beforeEach(() => {
  ratings.clear();
  mockQuery.mockReset();
  forgetViewerCap(1);
});

describe('rating scale', () => {
  it('maps TV ratings across to film ratings', () => {
    expect(isAllowedUnderCap('TV-PG', 'PG')).toBe(true);
    expect(isAllowedUnderCap('TV-14', 'PG')).toBe(false);
    expect(isAllowedUnderCap('TV-Y7', 'G')).toBe(true);
    expect(isAllowedUnderCap('TV-MA', 'R')).toBe(true);
  });

  it('puts NC-17 above every cap and hides unknown ratings', () => {
    expect(isAllowedUnderCap('NC-17', 'R')).toBe(false);
    expect(isAllowedUnderCap(null, 'R')).toBe(false);
    expect(isAllowedUnderCap(undefined, 'R')).toBe(false);
    expect(isAllowedUnderCap('NR', 'R')).toBe(false);
  });

  it('accepts only the four caps', () => {
    expect(RATING_OK.every(isRatingCap)).toBe(true);
    expect(isRatingCap('NC-17')).toBe(false);
    expect(isRatingCap(null)).toBe(false);
    expect(describeCap('PG-13')).toBe('PG-13 / TV-14');
  });
});
const RATING_OK = ['G', 'PG', 'PG-13', 'R'];

describe('mediaRefOf', () => {
  it('recognises TMDB movies and shows', () => {
    expect(mediaRefOf({ id: 550, title: 'Fight Club', release_date: '1999-10-15' })).toEqual({ mediaType: 'movie', tmdbId: 550, rating: undefined });
    expect(mediaRefOf({ id: 1396, name: 'Breaking Bad', first_air_date: '2008-01-20' })).toMatchObject({ mediaType: 'tv', tmdbId: 1396 });
    expect(mediaRefOf({ tmdbId: '12', title: 'Finding Nemo', mediaType: 'movie', content_rating: 'G' })).toEqual({ mediaType: 'movie', tmdbId: 12, rating: 'G' });
  });

  it('ignores people, cast, genres and seasons', () => {
    expect(mediaRefOf({ id: 287, name: 'Brad Pitt', media_type: 'person' })).toBeNull();
    expect(mediaRefOf({ id: 287, name: 'Brad Pitt', character: 'Tyler' })).toBeNull();
    expect(mediaRefOf({ id: 18, name: 'Drama' })).toBeNull();
    expect(mediaRefOf({ id: 3572, name: 'Season 1', season_number: 1 })).toBeNull();
  });
});

describe('filterPayloadForCap', () => {
  it('drops titles above the cap and unrated ones from every list', async () => {
    ratings.set('movie-1', 'PG');
    ratings.set('movie-2', 'R');
    ratings.set('tv-3', 'TV-PG');
    ratings.set('movie-4', null);
    const body = {
      sections: [
        { title: 'Trending', items: [
          { id: 1, title: 'Kid film', release_date: '2020-01-01' },
          { id: 2, title: 'Grown-up film', release_date: '2020-01-01' },
          { id: 4, title: 'Unrated film', release_date: '2020-01-01' },
        ] },
        { title: 'TV', items: [{ id: 3, name: 'Kid show', first_air_date: '2020-01-01' }] },
      ],
    };
    const out = (await filterPayloadForCap(body, 'PG')) as typeof body;
    expect(out.sections[0].items.map(i => i.id)).toEqual([1]);
    expect(out.sections[1].items).toHaveLength(1);
  });

  it('blocks a payload that is itself a title above the cap', async () => {
    ratings.set('movie-2', 'R');
    expect(await filterPayloadForCap({ id: 2, title: 'Grown-up film', release_date: '2020-01-01', genres: [] }, 'PG-13')).toBeNull();
  });

  it('trusts a rating the payload already carries', async () => {
    const out = await filterPayloadForCap([{ id: 9, title: 'X', mediaType: 'movie', content_rating: 'G' }], 'G');
    expect(out).toHaveLength(1);
  });

  it('leaves payloads with no titles alone', async () => {
    const body = { ok: true, genres: [{ id: 18, name: 'Drama' }] };
    expect(await filterPayloadForCap(body, 'G')).toBe(body);
  });
});

describe('getViewerCap', () => {
  it('never caps an admin', async () => {
    setUser({ is_admin: true, max_content_rating: 'PG' });
    expect(await getViewerCap(1)).toBeNull();
  });

  it('reads and caches a capped account', async () => {
    setUser({ max_content_rating: 'PG' });
    expect(await getViewerCap(1)).toBe('PG');
    expect(await getViewerCap(1)).toBe('PG');
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('ignores a value that is not a cap', async () => {
    setUser({ max_content_rating: 'NC-17' });
    expect(await getViewerCap(1)).toBeNull();
  });
});

describe('assertRequestAllowedForCap', () => {
  it('lets an uncapped account request anything', async () => {
    setUser({});
    await expect(assertRequestAllowedForCap(1, { mediaType: 'movie', tmdbId: 2 })).resolves.toBeUndefined();
  });

  it('refuses a title above the cap with the rating in the body', async () => {
    setUser({ max_content_rating: 'PG' });
    ratings.set('movie-2', 'R');
    const error = await assertRequestAllowedForCap(1, { mediaType: 'movie', tmdbId: 2 }).catch(e => e);
    expect(error).toBeInstanceOf(ContentRestrictedError);
    expect(error.httpStatus).toBe(409);
    expect(error.toBody()).toMatchObject({ code: 'content_rating_restricted', maxContentRating: 'PG', contentRating: 'R' });
  });

  it('refuses a title with no known rating', async () => {
    setUser({ max_content_rating: 'R' });
    await expect(assertRequestAllowedForCap(1, { mediaType: 'tv', tmdbId: 5 })).rejects.toBeInstanceOf(ContentRestrictedError);
  });

  it('allows a title within the cap', async () => {
    setUser({ max_content_rating: 'PG-13' });
    ratings.set('tv-5', 'TV-14');
    await expect(assertRequestAllowedForCap(1, { mediaType: 'tv', tmdbId: 5 })).resolves.toBeUndefined();
  });

  it('refuses the request when the cap cannot be read (fails closed, PLX-399)', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    await expect(assertRequestAllowedForCap(1, { mediaType: 'movie', tmdbId: 2 })).rejects.toThrow('db down');
  });
});
