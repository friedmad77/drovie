/// <reference types="jest" />

import { traktGet } from '../../../../shared/trakt/traktClient';
import traktService from '../traktService';
import settingsService from '../../../admin/services/settingsService';

// The transport seam is the shared Trakt client, not axios: identifying
// headers and 429 retry live there now (see shared/trakt/__tests__).
// These tests cover what stays in the service — the pagination walk itself.
jest.mock('../../../../shared/trakt/traktClient', () => ({
  traktGet: jest.fn(),
  isTraktBlockedError: (e: { response?: { status?: number } }) => e?.response?.status === 403,
  isTraktRateLimitError: (e: { response?: { status?: number } }) => e?.response?.status === 429,
  describeTraktError: (e: { response?: { status?: number } }) => `HTTP ${e?.response?.status}`,
}));
// Explicit factory rather than an automock: automocking would load the real
// tmdbClient to introspect its exports, and its module-level axios.create()
// would blow up against the axios automock.
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({
  tmdbGet: jest.fn(),
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() },
}));

const mockedAxios = { get: traktGet as jest.Mock };

/** Build `count` Trakt movie list items whose ranks start at `from`. */
const movies = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    rank: from + i,
    movie: {
      title: `Movie ${from + i}`,
      year: 2020,
      ids: { trakt: 1000 + from + i, slug: `movie-${from + i}`, tmdb: 500 + from + i },
    },
  }));

/** Build an axios-shaped response with lowercase pagination headers, as axios normalizes them. */
const traktPage = (data: unknown[], headers: Record<string, string> = {}) => ({
  data,
  headers,
});

const pageParams = (call: unknown[]) =>
  (call[1] as { params: Record<string, unknown> }).params;

describe('getTraktListItems: Trakt pagination', () => {
  beforeEach(() => {
    (settingsService.getSetting as jest.Mock).mockResolvedValue({ value: 'test-client-id' });
    // Keep the inter-page pacing out of test wall-clock time.
    jest.spyOn(traktService as never, 'delay').mockResolvedValue(undefined as never);
  });

  it('makes a single paged request when the list fits on one page', async () => {
    mockedAxios.get.mockResolvedValueOnce(
      traktPage(movies(1, 42), { 'x-pagination-page-count': '1', 'x-pagination-item-count': '42' })
    );

    const items = await traktService.getTraktListItems('some-list', 'someuser', 'movies');

    expect(items).toHaveLength(42);
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);

    const [url] = mockedAxios.get.mock.calls[0];
    expect(url).toBe('https://api.trakt.tv/users/someuser/lists/some-list/items/movies');
    // Timeout and identifying headers are the shared client's job now.
    expect(pageParams(mockedAxios.get.mock.calls[0])).toMatchObject({
      extended: 'full',
      limit: 100,
      page: 1,
    });
  });

  it('follows X-Pagination-Page-Count across every page and concatenates them in order', async () => {
    mockedAxios.get
      .mockResolvedValueOnce(traktPage(movies(1, 100), { 'x-pagination-page-count': '3' }))
      .mockResolvedValueOnce(traktPage(movies(101, 100), { 'x-pagination-page-count': '3' }))
      .mockResolvedValueOnce(traktPage(movies(201, 50), { 'x-pagination-page-count': '3' }));

    const items = await traktService.getTraktListItems('imdb-top-rated-movies', 'justin', 'movies');

    // The whole Top 250, not the first page of 100.
    expect(items).toHaveLength(250);
    expect(items[0].rank).toBe(1);
    expect(items[249].rank).toBe(250);

    expect(mockedAxios.get).toHaveBeenCalledTimes(3);
    expect(mockedAxios.get.mock.calls.map(pageParams).map(p => p.page)).toEqual([1, 2, 3]);
    expect(mockedAxios.get.mock.calls.map(pageParams).every(p => p.limit === 100)).toBe(true);
    expect(mockedAxios.get.mock.calls.map(pageParams).every(p => p.extended === 'full')).toBe(true);

    // Paced between page requests, but not after the last one.
    expect(traktService['delay']).toHaveBeenCalledTimes(2);
  });

  it('keeps requesting while pages come back full when the page-count header is missing', async () => {
    mockedAxios.get
      .mockResolvedValueOnce(traktPage(movies(1, 100)))
      .mockResolvedValueOnce(traktPage(movies(101, 40)));

    const items = await traktService.getTraktListItems('no-headers', 'someuser', 'movies');

    expect(items).toHaveLength(140);
    expect(mockedAxios.get).toHaveBeenCalledTimes(2);
  });

  it('stops after one request when the header is missing and the page is short', async () => {
    mockedAxios.get.mockResolvedValueOnce(traktPage(movies(1, 30)));

    const items = await traktService.getTraktListItems('short-list', 'someuser', 'movies');

    expect(items).toHaveLength(30);
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
  });

  it('stops on the first empty page when the header over-counts', async () => {
    // Real Trakt behaviour: on /items/movies the pagination headers describe the
    // *unfiltered* list, so page-count overshoots the filtered result set.
    mockedAxios.get
      .mockResolvedValueOnce(traktPage(movies(1, 15), { 'x-pagination-page-count': '4' }))
      .mockResolvedValueOnce(traktPage([], { 'x-pagination-page-count': '4' }));

    const items = await traktService.getTraktListItems('star-wars-canon-timeline', 'sonicwarrior', 'movies');

    expect(items).toHaveLength(15);
    expect(mockedAxios.get).toHaveBeenCalledTimes(2);
  });

  it('throws at the safety bound rather than returning a partial list', async () => {
    // Returning what it had would let syncCuratedList commit a truncation, since
    // that path deletes every row before reinserting.
    mockedAxios.get.mockResolvedValue(
      traktPage(movies(1, 100), { 'x-pagination-page-count': '99999' })
    );

    await expect(
      traktService.getTraktListItems('runaway', 'someuser', 'movies')
    ).rejects.toThrow(/safety bound/);

    expect(mockedAxios.get.mock.calls.length).toBeLessThanOrEqual(50);
  });

  it('throws when the walk outruns its wall-clock budget', async () => {
    // nginx cuts /api/ at 30s; a walk that would outlive the response has to fail
    // loudly instead of leaving the client with a 504 and the backend still working.
    mockedAxios.get.mockResolvedValue(
      traktPage(movies(1, 100), { 'x-pagination-page-count': '40' })
    );

    const start = Date.now();
    let now = start;
    jest.spyOn(Date, 'now').mockImplementation(() => {
      now += 9000; // 9s of "elapsed" per call
      return now;
    });

    await expect(
      traktService.getTraktListItems('slow-list', 'someuser', 'movies')
    ).rejects.toThrow(/Timed out paginating/);

    // Bailed on the budget, long before the 40 pages the header advertised.
    expect(mockedAxios.get.mock.calls.length).toBeLessThan(10);
  });

  it('returns [] on 404 instead of throwing', async () => {
    mockedAxios.get.mockRejectedValueOnce({ response: { status: 404 } });

    await expect(
      traktService.getTraktListItems('missing-list', 'someuser', 'movies')
    ).resolves.toEqual([]);
  });

  it('propagates non-404 errors', async () => {
    mockedAxios.get.mockRejectedValueOnce({ response: { status: 500 } });

    await expect(
      traktService.getTraktListItems('broken-list', 'someuser', 'movies')
    ).rejects.toBeDefined();
  });

  it('caps the response size so an upstream ignoring `limit` cannot flood memory', async () => {
    mockedAxios.get.mockResolvedValueOnce(
      traktPage(movies(1, 10), { 'x-pagination-page-count': '1' })
    );

    await traktService.getTraktListItems('a-list', 'someuser', 'movies');

    const config = mockedAxios.get.mock.calls[0][1] as { maxContentLength?: number };
    expect(config.maxContentLength).toBeGreaterThan(0);
    expect(config.maxContentLength).toBeLessThanOrEqual(50 * 1024 * 1024);
  });

  // 429 retry (Retry-After floored and capped, bounded attempts) moved into the
  // shared client when the five Trakt call sites were consolidated. It is
  // covered by src/shared/trakt/__tests__/traktClient.test.ts — keeping a copy
  // here would assert against this file's mock of that client, not real code.
  it('propagates a 403 edge block rather than swallowing it', async () => {
    // Trakt's Cloudflare edge 403s never reach the Trakt API. syncCuratedList
    // must not treat that as "the list is empty" and commit a truncation.
    mockedAxios.get.mockRejectedValueOnce({ response: { status: 403 } });

    await expect(
      traktService.getTraktListItems('blocked-list', 'someuser', 'movies')
    ).rejects.toMatchObject({ response: { status: 403 } });
  });

  describe('URL construction', () => {
    it('rejects a slug containing a relative path segment', async () => {
      await expect(
        traktService.getTraktListItems('../../oauth/token', 'someuser', 'movies')
      ).rejects.toThrow(/relative path segment/);

      expect(mockedAxios.get).not.toHaveBeenCalled();
    });

    it('percent-encodes query and fragment characters in the slug', async () => {
      mockedAxios.get.mockResolvedValue(traktPage([], { 'x-pagination-page-count': '1' }));

      await traktService.getTraktListItems('evil?page=99#x', 'someuser', 'movies');

      const url = mockedAxios.get.mock.calls[0][0] as string;
      expect(url).not.toMatch(/[?#]/);
      expect(url).toContain('evil%3Fpage%3D99%23x');
    });

    it('preserves legitimate slashes inside a slug', async () => {
      mockedAxios.get.mockResolvedValue(traktPage([], { 'x-pagination-page-count': '1' }));

      await traktService.getTraktListItems('nested/list-name', 'someuser', 'movies');

      expect(mockedAxios.get.mock.calls[0][0]).toBe(
        'https://api.trakt.tv/users/someuser/lists/nested/list-name/items/movies'
      );
    });
  });

  describe('getTraktListMeta', () => {
    it('reads the total from the header in a single request', async () => {
      mockedAxios.get.mockResolvedValueOnce(
        traktPage(movies(1, 1), { 'x-pagination-item-count': '250', 'x-pagination-page-count': '250' })
      );

      const meta = await traktService.getTraktListMeta('imdb-top-rated-movies', 'justin');

      expect(meta).toEqual({ exists: true, itemCount: 250 });
      expect(mockedAxios.get).toHaveBeenCalledTimes(1);
      expect(pageParams(mockedAxios.get.mock.calls[0])).toMatchObject({ page: 1 });
    });

    it('falls back to a short page length when the header is missing', async () => {
      mockedAxios.get.mockResolvedValueOnce(traktPage(movies(1, 37)));

      await expect(traktService.getTraktListMeta('a-list', 'someuser')).resolves.toEqual({
        exists: true,
        itemCount: 37,
      });
    });

    it('reports unknown rather than a page length when the header is missing and there may be more', async () => {
      // Requesting limit=1 here would have capped the fallback at 1, reporting
      // "1 item" for a list of any size. A full page means more pages exist.
      mockedAxios.get.mockResolvedValueOnce(traktPage(movies(1, 100)));

      await expect(traktService.getTraktListMeta('a-list', 'someuser')).resolves.toEqual({
        exists: true,
        itemCount: null,
      });

      // The request must ask for a full page, or the fallback above is meaningless.
      expect(pageParams(mockedAxios.get.mock.calls[0]).limit).toBe(100);
    });

    it('reports a missing list without throwing', async () => {
      mockedAxios.get.mockRejectedValueOnce({ response: { status: 404 } });

      await expect(traktService.getTraktListMeta('missing', 'someuser')).resolves.toEqual({
        exists: false,
        itemCount: null,
      });
    });
  });

  it('keeps the media-type endpoint suffix behaviour', async () => {
    mockedAxios.get.mockResolvedValue(traktPage([], { 'x-pagination-page-count': '1' }));

    await traktService.getTraktListItems('a-list', 'someuser', 'all');
    await traktService.getTraktListItems('a-list', 'someuser', 'shows');

    expect(mockedAxios.get.mock.calls[0][0]).toBe(
      'https://api.trakt.tv/users/someuser/lists/a-list/items'
    );
    expect(mockedAxios.get.mock.calls[1][0]).toBe(
      'https://api.trakt.tv/users/someuser/lists/a-list/items/shows'
    );
  });
});
