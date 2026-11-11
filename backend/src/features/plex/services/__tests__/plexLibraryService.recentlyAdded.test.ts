/// <reference types="jest" />

/**
 * Plex omits the nested `Guid` array from *section listing* responses
 * (`/recentlyAdded`, `/all`) unless the request carries `includeGuids=1`.
 * The per-item `/library/metadata/<rk>` endpoint always includes it, which is
 * why the sync service's rows have correct `tmdb_id` while the shelf did not.
 *
 * Without the param, `extractIdFromGuid(item.Guid, 'tmdb')` returns undefined
 * for EVERY item, so `/api/movies/plex/recently-added`'s "trusted TMDB id"
 * fast path never fires and every movie falls through to fuzzy TMDB title
 * search. That silently mis-identified titles whose names collide with other
 * films — "Zombies" (2018, tmdb 483980) resolved to the unrelated 2016
 * "Zombies" (tmdb 472876), and "Zombies 2" to "Zombies from Sector 9".
 *
 * These tests pin the query param, because the failure is invisible: the
 * endpoint still returns a full, plausible-looking shelf.
 */

jest.mock('../../../../shared/utils/configHelper');
jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../plexHttpClient', () => ({
  __esModule: true,
  plexFetch: jest.fn(),
  CircuitBreakerOpenError: class CircuitBreakerOpenError extends Error {},
}));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(), serviceDebug: jest.fn(),
  })),
}));

import plexLibraryService from '../plexLibraryService';
import configHelper from '../../../../shared/utils/configHelper';
import { plexFetch } from '../plexHttpClient';

const mockConfig = configHelper as jest.Mocked<typeof configHelper>;
const mockFetch = plexFetch as jest.Mock;

const BASE_URL = 'http://plex.local:32400';
const TOKEN = 'test-token';

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

/** A `/recentlyAdded` payload as Plex returns it WITH includeGuids=1. */
const zombiesPayload = {
  MediaContainer: {
    Metadata: [
      {
        key: '/library/metadata/52991',
        ratingKey: '52991',
        title: 'Zombies',
        year: 2018,
        addedAt: 1770000000,
        Guid: [
          { id: 'imdb://tt6878820' },
          { id: 'tmdb://483980' },
          { id: 'tvdb://2077' },
        ],
      },
    ],
  },
};

describe('plexLibraryService recently-added GUID resolution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // getLibraries() memoises per baseUrl+token; vary the token so each test
    // starts from a cold cache instead of inheriting the previous run's.
    mockConfig.getPlexServerUrl.mockResolvedValue(BASE_URL);
    mockConfig.getPlexToken.mockResolvedValue(`${TOKEN}-${Math.random()}`);
  });

  describe('getRecentlyAddedMovies', () => {
    beforeEach(() => {
      mockFetch.mockImplementation(async (url: string) => {
        if (url.includes('/library/sections?')) {
          return ok({ MediaContainer: { Directory: [{ key: '1', type: 'movie', title: 'Movies' }] } });
        }
        return ok(zombiesPayload);
      });
    });

    it('requests includeGuids=1 so Plex returns the Guid array', async () => {
      await plexLibraryService.getRecentlyAddedMovies(20);

      const recentlyAddedUrl = mockFetch.mock.calls
        .map(([url]: [string]) => url)
        .find((url: string) => url.includes('/recentlyAdded'));

      expect(recentlyAddedUrl).toBeDefined();
      expect(recentlyAddedUrl).toContain('includeGuids=1');
    });

    it('surfaces the TMDB id from the Guid array', async () => {
      const movies = await plexLibraryService.getRecentlyAddedMovies(20);

      expect(movies).toHaveLength(1);
      expect(movies[0].tmdbId).toBe('483980');
      expect(movies[0].imdbId).toBe('tt6878820');
    });
  });

  describe('getRecentlyAddedTVShows', () => {
    beforeEach(() => {
      mockFetch.mockImplementation(async (url: string) => {
        if (url.includes('/library/sections?')) {
          return ok({ MediaContainer: { Directory: [{ key: '2', type: 'show', title: 'TV Shows' }] } });
        }
        return ok({
          MediaContainer: {
            Metadata: [
              {
                key: '/library/metadata/9001',
                ratingKey: '9001',
                type: 'show',
                title: 'Ghosts',
                year: 2021,
                addedAt: 1770000000,
                Guid: [{ id: 'imdb://tt11379026' }, { id: 'tmdb://100088' }],
              },
            ],
          },
        });
      });
    });

    it('requests includeGuids=1 so Plex returns the Guid array', async () => {
      await plexLibraryService.getRecentlyAddedTVShows(20);

      const recentlyAddedUrl = mockFetch.mock.calls
        .map(([url]: [string]) => url)
        .find((url: string) => url.includes('/recentlyAdded'));

      expect(recentlyAddedUrl).toBeDefined();
      expect(recentlyAddedUrl).toContain('includeGuids=1');
    });

    it('surfaces the TMDB id from the Guid array', async () => {
      const shows = await plexLibraryService.getRecentlyAddedTVShows(20);

      expect(shows).toHaveLength(1);
      expect(shows[0].tmdbId).toBe('100088');
      expect(shows[0].type).toBe('show');
    });
  });

  /**
   * `includeGuids=1` populates `Guid` on EVERY item a TV section returns — and a
   * TV section's `recentlyAdded` returns episodes and seasons, not shows. Those
   * Guids are episode- and season-scoped, but `tvDiscovery`'s Tier 2 and
   * `newsletterService` both read `tmdbId` off these objects as a SHOW id.
   *
   * TMDB's episode and show id spaces overlap in the low range — Breaking Bad
   * S1E1 is episode 62085 and `GET /tv/62085` returns the unrelated show "Shades
   * of Guilt" — so leaking one through doesn't 404, it silently resolves to the
   * wrong show. Exactly the failure this file's movie tests exist to prevent.
   */
  describe('getRecentlyAddedTVShows with episode/season items', () => {
    const guidFor = (tmdb: string) => [{ id: 'imdb://tt0959621' }, { id: `tmdb://${tmdb}` }];

    beforeEach(() => {
      mockFetch.mockImplementation(async (url: string) => {
        if (url.includes('/library/sections?')) {
          return ok({ MediaContainer: { Directory: [{ key: '2', type: 'show', title: 'TV Shows' }] } });
        }
        return ok({
          MediaContainer: {
            Metadata: [
              {
                key: '/library/metadata/62085',
                ratingKey: '62085',
                type: 'episode',
                title: 'Pilot',
                grandparentTitle: 'Breaking Bad',
                grandparentKey: '/library/metadata/500',
                parentTitle: 'Season 1',
                parentIndex: 1,
                index: 1,
                addedAt: 1770000000,
                // The EPISODE's own TMDB entry — not the show's (1396).
                Guid: guidFor('62085'),
              },
              {
                key: '/library/metadata/700',
                ratingKey: '700',
                type: 'season',
                title: 'Season 1',
                parentTitle: 'Breaking Bad',
                parentKey: '/library/metadata/500',
                index: 1,
                addedAt: 1769000000,
                Guid: guidFor('3572'),
              },
            ],
          },
        });
      });
    });

    it('does not expose an episode-scoped TMDB/IMDB id as the show id', async () => {
      const items = await plexLibraryService.getRecentlyAddedTVShows(20);
      const episode = items.find(i => i.type === 'episode');

      expect(episode).toBeDefined();
      expect(episode!.showTitle).toBe('Breaking Bad');
      expect(episode!.tmdbId).toBeUndefined();
      expect(episode!.imdbId).toBeUndefined();
    });

    it('does not expose a season-scoped TMDB/IMDB id as the show id', async () => {
      const items = await plexLibraryService.getRecentlyAddedTVShows(20);
      const season = items.find(i => i.type === 'season');

      expect(season).toBeDefined();
      expect(season!.showTitle).toBe('Breaking Bad');
      expect(season!.tmdbId).toBeUndefined();
      expect(season!.imdbId).toBeUndefined();
    });
  });
});
