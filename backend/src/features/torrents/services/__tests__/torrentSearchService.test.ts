import torrentSearchService from '../torrentSearchService';
import torrentFilteringService from '../torrentFilteringService';
import settingsService from '../../../admin/services/settingsService';

jest.mock('../torrentFilteringService');
jest.mock('../torrentScoringService');
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  })
}));

describe('TorrentSearchService.searchForSeasonPack', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (settingsService.getJackettConfig as jest.Mock).mockResolvedValue({
      enabled: true,
      url: 'http://jackett',
      apiKey: 'key',
      timeout: 1000
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ Results: [] })
    }) as unknown as typeof fetch;
    (torrentFilteringService.filterTorrents as jest.Mock).mockResolvedValue({
      results: [],
      stats: { totalResults: 0, filteredBySeeders: 0, filteredByContentMatch: 0, filteredByExcludedTerms: 0, finalResults: 0 },
      decisions: []
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("filters season packs by the show's year when one is given", async () => {
    await torrentSearchService.searchForSeasonPack('Robin Hood', 1, 2006);

    expect(torrentFilteringService.filterTorrents).toHaveBeenCalledWith([], {
      contentType: 'season',
      showName: 'Robin Hood',
      seasonNumber: 1,
      showYear: 2006
    });
  });

  it('keeps the year out of the Jackett query so year-less pack titles are still found', async () => {
    await torrentSearchService.searchForSeasonPack('Robin Hood', 1, 2006);

    const url = new URL((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(url.searchParams.get('Query')).toBe('Robin Hood S01');
  });

  describe('dotted-initialism show names', () => {
    const jackettItem = (title: string, link: string) => ({
      Title: title, Size: 1, Seeders: 5, Peers: 5, Link: link, Tracker: 'TorrentDay', CategoryDesc: 'TV'
    });

    it('queries both spellings and merges the results without duplicates', async () => {
      (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
        const query = new URL(url).searchParams.get('Query');
        const results = query === 'Magnum, P.I. S01'
          ? [jackettItem('Magnum P I 1980 S01 REMASTERED', 'l1'), jackettItem('Magnum PI 1980 S01 x264-OFT', 'l2')]
          : [jackettItem('Magnum PI 1980 S01 x264-OFT', 'l2'), jackettItem('Magnum PI S01 720p', 'l3')];
        return { ok: true, json: async () => ({ Results: results }) };
      });

      const result = await torrentSearchService.searchForSeasonPack('Magnum, P.I.', 1, 1980);

      const queries = (global.fetch as jest.Mock).mock.calls.map(([url]) => new URL(url).searchParams.get('Query'));
      expect(queries).toEqual(['Magnum, P.I. S01', 'Magnum PI S01']);
      const merged = (torrentFilteringService.filterTorrents as jest.Mock).mock.calls[0][0];
      expect(merged.map((r: { Link: string }) => r.Link)).toEqual(['l1', 'l2', 'l3']);
      expect(result.searchQuery).toBe('Magnum, P.I. S01 | Magnum PI S01');
    });

    it('still returns the other spelling when one query fails', async () => {
      (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
        const query = new URL(url).searchParams.get('Query');
        if (query === 'Magnum, P.I. S01') return { ok: false, status: 500 };
        return { ok: true, json: async () => ({ Results: [jackettItem('Magnum PI 1980 S01 x264-OFT', 'l2')] }) };
      });

      await torrentSearchService.searchForSeasonPack('Magnum, P.I.', 1, 1980);

      const merged = (torrentFilteringService.filterTorrents as jest.Mock).mock.calls[0][0];
      expect(merged.map((r: { Link: string }) => r.Link)).toEqual(['l2']);
    });

    it('searches single episodes with both spellings too', async () => {
      await torrentSearchService.searchForRequest({
        id: 1, type: 'episode', tmdb_id: 734, title: 'Magnum, P.I. S01E03',
        show_name: 'Magnum, P.I.', season_number: 1, episode_number: 3, year: 1980
      });

      const queries = (global.fetch as jest.Mock).mock.calls.map(([url]) => new URL(url).searchParams.get('Query'));
      expect(queries).toEqual(['Magnum, P.I. S01E03', 'Magnum PI S01E03']);
    });

    it('sends a single query for an ordinary show name', async () => {
      await torrentSearchService.searchForSeasonPack('Breaking Bad', 1, 2008);

      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });
});
