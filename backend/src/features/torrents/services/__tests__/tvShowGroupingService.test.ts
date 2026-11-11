import { tvShowGroupingService, TVShowGrouping } from '../tvShowGroupingService';
import torrentSearchService from '../torrentSearchService';
import torrentScoringService from '../torrentScoringService';

// Mock dependencies
jest.mock('../torrentSearchService');
jest.mock('../torrentScoringService');
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  })
}));

describe('TVShowGroupingService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('processSeasonPacksForGroupings', () => {
    const buildGrouping = (): Record<string, TVShowGrouping> => ({
      'Test Show_S1': {
        show_name: 'Test Show',
        tmdb_id: 123,
        season: 1,
        episodes: [
          { id: 1, type: 'episode', tmdb_id: 123, title: 'Test Show S01E01' },
          { id: 2, type: 'episode', tmdb_id: 123, title: 'Test Show S01E02' },
          { id: 3, type: 'episode', tmdb_id: 123, title: 'Test Show S01E03' }
        ],
        searchMode: 'season_pack',
        reason: 'complete_season',
        allEpisodesAired: true
      }
    });

    it('attaches the filtering pipeline and scoring details to the season pack result', async () => {
      (torrentSearchService.searchForSeasonPack as jest.Mock).mockResolvedValue({
        torrents: [
          { title: 'Test Show S01 1080p', size: 30e9, seeders: 100, quality: '1080p', source: 'WEB-DL', downloadUrl: 'http://a', tracker: 'X' }
        ],
        filteringStats: {
          totalResults: 5,
          filteredBySeeders: 1,
          filteredByContentMatch: 2,
          filteredByExcludedTerms: 1,
          finalResults: 1
        },
        filteringDecisions: [
          { torrentTitle: 'Test Show S01 1080p', tracker: 'X', seeders: 100, size: 30e9, passed: true, filters: {} }
        ],
        searchQuery: 'Test Show S01'
      });

      (torrentScoringService.scoreTorrents as jest.Mock).mockResolvedValue([
        {
          torrent: { title: 'Test Show S01 1080p', size: 30e9, seeders: 100, quality: '1080p', source: 'WEB-DL', downloadUrl: 'http://a', tracker: 'X', originalIndex: 0 },
          score: { total: 85, breakdown: { quality: 75, seeders: 90, size: 80, source: 85, encode: 70 }, weights: {}, confidence: 'high' }
        }
      ]);
      (torrentSearchService.delay as jest.Mock).mockResolvedValue(undefined);

      const result = await tvShowGroupingService.processSeasonPacksForGroupings(buildGrouping());

      const detailedLogs = result['Test Show_S1'].seasonPackResult?.detailedLogs;
      expect(detailedLogs).toBeDefined();

      // Filtering pipeline preserved
      expect(detailedLogs!.filtering).toBeDefined();
      expect(detailedLogs!.filtering!.searchQuery).toBe('Test Show S01');
      expect(detailedLogs!.filtering!.filteringStats.totalResults).toBe(5);
      expect(detailedLogs!.filtering!.filteringStats.finalResults).toBe(1);
      expect(detailedLogs!.filtering!.filteringDecisions).toHaveLength(1);
      expect(detailedLogs!.filtering!.jackettResultsCount).toBe(5);

      // Scoring details preserved
      expect(detailedLogs!.scoring).toBeDefined();
      expect(detailedLogs!.scoring!.scoredTorrents).toHaveLength(1);
      expect(detailedLogs!.scoring!.scoredTorrents[0].score.total).toBe(85);
      expect(detailedLogs!.scoring!.scoredTorrents[0].torrent.title).toBe('Test Show S01 1080p');
      expect(detailedLogs!.scoring!.selectedIndex).toBe(0);
    });

    it("scores with the show's year and records the year filter for the picker", async () => {
      const decision = (title: string, reason?: string) => ({
        torrentTitle: title, tracker: 'X', seeders: 5, size: 1, passed: !reason,
        filters: { contentMatch: { passed: !reason, reason } }
      });
      (torrentSearchService.searchForSeasonPack as jest.Mock).mockResolvedValue({
        torrents: [{ title: 'Test Show 2006 S01 1080p', size: 30e9, seeders: 5, downloadUrl: 'http://a', tracker: 'X' }],
        filteringStats: { totalResults: 3, filteredBySeeders: 0, filteredByContentMatch: 2, filteredByExcludedTerms: 0, finalResults: 1 },
        filteringDecisions: [
          decision('Test Show 2006 S01 1080p'),
          decision('Test Show 2019 S01', 'Show title mismatch: Year mismatch: torrent has 2019, expected 2006 (±1 year)'),
          decision('Test Show S01E01', 'Torrent has episode pattern (not a season pack)')
        ],
        searchQuery: 'Test Show S01'
      });
      (torrentScoringService.scoreTorrents as jest.Mock).mockResolvedValue([
        { torrent: { title: 'Test Show 2006 S01 1080p', size: 30e9, seeders: 5, originalIndex: 0 }, score: { total: 70 } }
      ]);
      (torrentSearchService.delay as jest.Mock).mockResolvedValue(undefined);

      const groupings = buildGrouping();
      groupings['Test Show_S1'].episodes.forEach(ep => { ep.year = 2006; });

      const result = await tvShowGroupingService.processSeasonPacksForGroupings(groupings);

      expect(torrentScoringService.scoreTorrents).toHaveBeenCalledWith(expect.any(Array), 'season', 3, 2006);
      const filtering = result['Test Show_S1'].seasonPackResult?.detailedLogs?.filtering;
      expect(filtering?.showYear).toBe(2006);
      expect(filtering?.yearRejectedCount).toBe(1);
    });

    it("passes the show's year to the season pack search so wrong-year packs are filtered", async () => {
      (torrentSearchService.searchForSeasonPack as jest.Mock).mockResolvedValue({
        torrents: [],
        searchQuery: 'Test Show S01'
      });
      (torrentSearchService.delay as jest.Mock).mockResolvedValue(undefined);

      const groupings = buildGrouping();
      groupings['Test Show_S1'].episodes.forEach(ep => { ep.year = 2006; });

      await tvShowGroupingService.processSeasonPacksForGroupings(groupings);

      expect(torrentSearchService.searchForSeasonPack).toHaveBeenCalledWith('Test Show', 1, 2006);
    });
  });
});
