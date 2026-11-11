import { pool } from '../../../../shared/database/db';
import settingsService from '../../../admin/services/settingsService';
import { tmdbGet } from '../../../../shared/tmdb/tmdbClient';
import { fanartService, selectBestTmdbLogo, MISSING_LOGO_RECHECK_MS } from '../fanartService';

jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() },
}));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));

const query = pool.query as unknown as jest.Mock;
const getSetting = settingsService.getSetting as unknown as jest.Mock;
const tmdb = tmdbGet as unknown as jest.Mock;
const fetchMock = jest.fn();

const TMDB_LOGO = 'https://image.tmdb.org/t/p/original/tmdb-logo.png';
const fanartImg = (url: string, lang = 'en', likes = '1') => ({ id: url, url, lang, likes });
const fanartResponse = (body: object, status = 200) =>
  ({ status, ok: status >= 200 && status < 300, statusText: '', json: async () => body });
const tmdbLogos = (logos: object[]) => ({ data: { logos } });

/** Queue the cache SELECT result, then let every later query (the upsert) resolve. */
function cacheRow(row: object | null) {
  query.mockResolvedValueOnce({ rows: row ? [row] : [] });
  query.mockResolvedValue({ rows: [] });
}
const upserts = () => query.mock.calls.filter(c => String(c[0]).includes('INSERT INTO media_image_cache'));

beforeEach(() => {
  query.mockReset();
  tmdb.mockReset();
  fetchMock.mockReset();
  getSetting.mockReset();
  getSetting.mockImplementation(async (key: string) => ({ value: `${key}-value` }));
  (global as any).fetch = fetchMock;
  fanartService.clearCache();
});

describe('selectBestTmdbLogo', () => {
  it('prefers English over language-neutral, then votes', () => {
    expect(selectBestTmdbLogo([
      { file_path: '/neutral.png', iso_639_1: null, vote_average: 9 },
      { file_path: '/en-low.png', iso_639_1: 'en', vote_average: 2 },
      { file_path: '/en-high.png', iso_639_1: 'en', vote_average: 5 },
    ])).toBe('https://image.tmdb.org/t/p/original/en-high.png');
  });

  it('falls back to a language-neutral logo when no English one exists', () => {
    expect(selectBestTmdbLogo([{ file_path: '/neutral.png', iso_639_1: null }]))
      .toBe('https://image.tmdb.org/t/p/original/neutral.png');
  });

  it('rejects foreign-language and SVG logos', () => {
    expect(selectBestTmdbLogo([
      { file_path: '/ja.png', iso_639_1: 'ja', vote_average: 10 },
      { file_path: '/en.svg', iso_639_1: 'en', vote_average: 10 },
    ])).toBeNull();
  });
});

describe('getMovieImages logo chain', () => {
  it('uses the Fanart logo and does not ask TMDB', async () => {
    cacheRow(null);
    fetchMock.mockResolvedValueOnce(fanartResponse({
      hdmovielogo: [fanartImg('https://fanart/logo.png')],
      moviebackground: [fanartImg('https://fanart/bg.jpg')],
    }));

    const result = await fanartService.getMovieImages(1);

    expect(result).toEqual({ clearLogo: 'https://fanart/logo.png', background: 'https://fanart/bg.jpg' });
    expect(tmdb).not.toHaveBeenCalled();
    expect(upserts()[0][1]).toEqual([1, 'movie', null, 'https://fanart/logo.png', 'https://fanart/bg.jpg', 'fanart']);
  });

  it('falls back to TMDB when Fanart has no logo, keeping the Fanart background', async () => {
    cacheRow(null);
    fetchMock.mockResolvedValueOnce(fanartResponse({ moviebackground: [fanartImg('https://fanart/bg.jpg')] }));
    tmdb.mockResolvedValueOnce(tmdbLogos([{ file_path: '/tmdb-logo.png', iso_639_1: 'en' }]));

    const result = await fanartService.getMovieImages(2);

    expect(result).toEqual({ clearLogo: TMDB_LOGO, background: 'https://fanart/bg.jpg' });
    expect(tmdb).toHaveBeenCalledWith('/movie/2/images', expect.objectContaining({
      params: expect.objectContaining({ include_image_language: 'en,null' }),
    }));
    expect(upserts()[0][1]).toEqual([2, 'movie', null, TMDB_LOGO, 'https://fanart/bg.jpg', 'tmdb']);
  });

  it('ignores a foreign-only Fanart logo and falls through to TMDB', async () => {
    cacheRow(null);
    fetchMock.mockResolvedValueOnce(fanartResponse({ hdmovielogo: [fanartImg('https://fanart/ja.png', 'ja', '99')] }));
    tmdb.mockResolvedValueOnce(tmdbLogos([{ file_path: '/tmdb-logo.png', iso_639_1: 'en' }]));

    expect((await fanartService.getMovieImages(3))?.clearLogo).toBe(TMDB_LOGO);
  });

  it('accepts a Fanart logo tagged "00" (no language)', async () => {
    cacheRow(null);
    fetchMock.mockResolvedValueOnce(fanartResponse({ movielogo: [fanartImg('https://fanart/neutral.png', '00')] }));

    expect((await fanartService.getMovieImages(4))?.clearLogo).toBe('https://fanart/neutral.png');
    expect(tmdb).not.toHaveBeenCalled();
  });

  it('still uses TMDB when Fanart is not configured', async () => {
    getSetting.mockImplementation(async (key: string) =>
      key === 'fanart_api_key' ? null : { value: 'tmdb-key' });
    cacheRow(null);
    tmdb.mockResolvedValueOnce(tmdbLogos([{ file_path: '/tmdb-logo.png', iso_639_1: 'en' }]));

    expect(await fanartService.getMovieImages(5)).toEqual({ clearLogo: TMDB_LOGO, background: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('caches a confirmed miss but returns null', async () => {
    cacheRow(null);
    fetchMock.mockResolvedValueOnce(fanartResponse({}, 404));
    tmdb.mockResolvedValueOnce(tmdbLogos([]));

    expect(await fanartService.getMovieImages(6)).toBeNull();
    expect(upserts()).toHaveLength(1);
  });

  it('does not stamp the cache when an upstream errored and no logo was found', async () => {
    cacheRow(null);
    fetchMock.mockResolvedValueOnce(fanartResponse({}, 503));
    tmdb.mockResolvedValueOnce(tmdbLogos([]));

    await fanartService.getMovieImages(7);
    expect(upserts()).toHaveLength(0);
  });

  it('treats a TMDB failure as an error, not a miss', async () => {
    cacheRow(null);
    fetchMock.mockResolvedValueOnce(fanartResponse({ moviebackground: [fanartImg('https://fanart/bg.jpg')] }));
    tmdb.mockRejectedValueOnce(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));

    expect(await fanartService.getMovieImages(8)).toEqual({ clearLogo: null, background: 'https://fanart/bg.jpg' });
    expect(upserts()).toHaveLength(0);
  });
});

describe('cache freshness', () => {
  const now = Date.now();

  it('serves a row with a logo without any upstream call, however old', async () => {
    cacheRow({ clearlogo_url: 'https://cached/logo.png', background_url: null, tvdb_id: null,
      fetched_at: new Date(now - 365 * 24 * 3600 * 1000) });

    expect((await fanartService.getMovieImages(10))?.clearLogo).toBe('https://cached/logo.png');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(tmdb).not.toHaveBeenCalled();
  });

  it('serves a recent logo-less row without refetching', async () => {
    cacheRow({ clearlogo_url: null, background_url: 'https://cached/bg.jpg', tvdb_id: null,
      fetched_at: new Date(now - MISSING_LOGO_RECHECK_MS / 2) });

    expect(await fanartService.getMovieImages(11)).toEqual({ clearLogo: null, background: 'https://cached/bg.jpg' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rechecks a stale logo-less row — the background-only row no longer freezes the title', async () => {
    cacheRow({ clearlogo_url: null, background_url: 'https://cached/bg.jpg', tvdb_id: null,
      fetched_at: new Date(now - MISSING_LOGO_RECHECK_MS - 1000) });
    fetchMock.mockResolvedValueOnce(fanartResponse({ hdmovielogo: [fanartImg('https://fanart/new-logo.png')] }));

    expect(await fanartService.getMovieImages(12))
      .toEqual({ clearLogo: 'https://fanart/new-logo.png', background: 'https://cached/bg.jpg' });
  });

  it('keeps the cached background when a recheck errors', async () => {
    cacheRow({ clearlogo_url: null, background_url: 'https://cached/bg.jpg', tvdb_id: null,
      fetched_at: new Date(now - MISSING_LOGO_RECHECK_MS - 1000) });
    fetchMock.mockRejectedValueOnce(new Error('network'));
    tmdb.mockResolvedValueOnce(tmdbLogos([]));

    expect(await fanartService.getMovieImages(13)).toEqual({ clearLogo: null, background: 'https://cached/bg.jpg' });
  });
});

describe('getTVShowImages', () => {
  it('resolves the TVDB id for Fanart and falls back to TMDB /tv images', async () => {
    cacheRow(null);
    tmdb.mockImplementation(async (url: string) => {
      if (url === '/tv/20/external_ids') return { data: { tvdb_id: 777 } };
      if (url === '/tv/20/images') return tmdbLogos([{ file_path: '/tmdb-logo.png', iso_639_1: 'en' }]);
      throw new Error(`unexpected ${url}`);
    });
    fetchMock.mockResolvedValueOnce(fanartResponse({ showbackground: [fanartImg('https://fanart/tv-bg.jpg')] }));

    const result = await fanartService.getTVShowImages(20);

    expect(fetchMock.mock.calls[0][0]).toContain('/tv/777?');
    expect(result).toEqual({ clearLogo: TMDB_LOGO, background: 'https://fanart/tv-bg.jpg' });
    expect(upserts()[0][1]).toEqual([20, 'tv', 777, TMDB_LOGO, 'https://fanart/tv-bg.jpg', 'tmdb']);
  });

  it('still tries TMDB when the show has no TVDB id', async () => {
    cacheRow(null);
    tmdb.mockImplementation(async (url: string) => {
      if (url === '/tv/21/external_ids') return { data: {} };
      if (url === '/tv/21/images') return tmdbLogos([{ file_path: '/tmdb-logo.png', iso_639_1: null }]);
      throw new Error(`unexpected ${url}`);
    });

    expect((await fanartService.getTVShowImages(21))?.clearLogo).toBe(TMDB_LOGO);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
