import torrentScoringService, { TorrentForScoring, countSeasonsInTitle, YEAR_MATCH_BONUS } from '../torrentScoringService';
import settingsService from '../../../admin/services/settingsService';

// Mock dependencies
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  })
}));

describe('TorrentScoringService', () => {
  // Helper to create a mock Setting object
  const mockSetting = (value: string) => ({
    id: 1,
    key: '',
    value,
    description: null,
    category: 'torrents'
  });

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock getSetting to return appropriate values
    (settingsService.getSetting as jest.Mock).mockImplementation((key: string) => {
      const settings: Record<string, string> = {
        'torrent_scoring_quality_weight': '30',
        'torrent_scoring_seeders_weight': '25',
        'torrent_scoring_size_weight': '10',
        'torrent_scoring_source_weight': '10',
        'torrent_scoring_encode_weight': '25',
        'torrent_bulk_min_score': '60',
        'torrent_size_filter_mode': 'soft',
        'torrent_size_penalty_factor': '0.5',
        'torrent_movie_min_size_gb': '1.5',
        'torrent_movie_max_size_gb': '25',
        'torrent_movie_optimal_size_gb': '8',
        'torrent_episode_min_size_gb': '0.3',
        'torrent_episode_max_size_gb': '5',
        'torrent_episode_optimal_size_gb': '1.5',
        'torrent_season_min_size_gb': '5',
        'torrent_season_max_size_gb': '60',
        'torrent_season_optimal_size_gb': '15'
      };

      const value = settings[key];
      return Promise.resolve(value ? mockSetting(value) : null);
    });

    torrentScoringService.clearConfigCache();
  });

  describe('scoreTorrent', () => {
    it('should score a high-quality movie torrent', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.Title.2024.1080p.BluRay.x264.DTS-HD.MA.5.1-GROUP',
        size: 8 * 1024 * 1024 * 1024, // 8GB (optimal)
        seeders: 50,
        quality: '1080p',
        source: 'BluRay'
      };

      const score = await torrentScoringService.scoreTorrent(torrent, 'movie');

      expect(score.total).toBeGreaterThanOrEqual(70);
      expect(score.confidence).toBe('high');
      expect(score.breakdown.quality).toBe(75); // 1080p
      expect(score.breakdown.source).toBe(100); // BluRay
      expect(score.breakdown.size).toBeGreaterThan(90); // Near optimal
      expect(score.breakdown.encode).toBeGreaterThan(0); // Encode quality detected
      expect(score.warnings).toBeUndefined();
    });

    it('should score a 4K torrent with maximum quality score', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.Title.2024.2160p.WEB-DL.x265.DDP5.1',
        size: 12 * 1024 * 1024 * 1024, // 12GB
        seeders: 30
      };

      const score = await torrentScoringService.scoreTorrent(torrent, 'movie');

      expect(score.breakdown.quality).toBe(100); // 4K/2160p
      expect(score.breakdown.source).toBe(85); // WEB-DL
      expect(score.breakdown.encode).toBeGreaterThan(0); // Has encode info
    });

    it('should penalize torrents with no seeders', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.Title.2024.1080p.BluRay.x264',
        size: 8 * 1024 * 1024 * 1024,
        seeders: 0
      };

      const score = await torrentScoringService.scoreTorrent(torrent, 'movie');

      expect(score.breakdown.seeders).toBe(0);
      expect(score.confidence).toBe('low');
      expect(score.warnings).toContain('No seeders available');
      expect(score.penalties?.noSeeders).toBe(true);
    });

    it('should warn about very low seeders', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.Title.2024.720p.HDTV',
        size: 4 * 1024 * 1024 * 1024,
        seeders: 2
      };

      const score = await torrentScoringService.scoreTorrent(torrent, 'movie');

      expect(score.breakdown.seeders).toBe(10);
      expect(score.warnings).toContain('Very low seeders (2)');
    });

    it('should penalize files outside size range', async () => {
      const tooSmall: TorrentForScoring = {
        title: 'Movie.Title.2024.1080p.BluRay.x264',
        size: 0.5 * 1024 * 1024 * 1024, // 0.5GB (below min)
        seeders: 50
      };

      const scoreSmall = await torrentScoringService.scoreTorrent(tooSmall, 'movie');

      expect(scoreSmall.breakdown.size).toBe(0);
      expect(scoreSmall.warnings).toContainEqual(expect.stringContaining('File size too small'));
      expect(scoreSmall.penalties?.sizePenalty).toBe(1);

      const tooLarge: TorrentForScoring = {
        title: 'Movie.Title.2024.1080p.BluRay.REMUX',
        size: 30 * 1024 * 1024 * 1024, // 30GB (above max)
        seeders: 50
      };

      const scoreLarge = await torrentScoringService.scoreTorrent(tooLarge, 'movie');

      expect(scoreLarge.breakdown.size).toBe(0);
      expect(scoreLarge.warnings).toContainEqual(expect.stringContaining('File size too large'));
      expect(scoreLarge.penalties?.sizePenalty).toBe(1);
    });

    it('should apply size penalty in soft mode', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.Title.2024.1080p.BluRay.x264',
        size: 0.5 * 1024 * 1024 * 1024, // Too small
        seeders: 50
      };

      const score = await torrentScoringService.scoreTorrent(torrent, 'movie');

      // Score should be reduced by penalty factor (0.5)
      expect(score.total).toBeLessThan(50);
      expect(score.warnings).toContainEqual(expect.stringContaining('Size penalty applied'));
    });

    it('should score CAM releases very low', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.Title.2024.CAM.XviD',
        size: 1.5 * 1024 * 1024 * 1024,
        seeders: 100
      };

      const score = await torrentScoringService.scoreTorrent(torrent, 'movie');

      expect(score.breakdown.source).toBe(10); // CAM source
      expect(score.total).toBeLessThan(50); // Adjusted to account for seeders score
      expect(score.confidence).toBe('low'); // Low due to poor quality and source despite good seeders
    });

    it('should handle TV episode sizing correctly', async () => {
      const episode: TorrentForScoring = {
        title: 'Show.S01E01.1080p.WEB-DL.x264',
        size: 1.5 * 1024 * 1024 * 1024, // 1.5GB (optimal for episode)
        seeders: 30
      };

      const score = await torrentScoringService.scoreTorrent(episode, 'episode');

      expect(score.breakdown.size).toBeGreaterThan(90); // Near optimal for episode
      expect(score.warnings).toBeUndefined();
    });

    it('should handle season pack sizing correctly', async () => {
      const season: TorrentForScoring = {
        title: 'Show.S01.Complete.1080p.BluRay.x264',
        size: 15 * 1024 * 1024 * 1024, // 15GB (optimal for season)
        seeders: 20
      };

      const score = await torrentScoringService.scoreTorrent(season, 'season');

      expect(score.breakdown.size).toBeGreaterThan(90); // Near optimal for season
      expect(score.warnings).toBeUndefined();
    });
  });

  describe('scoreTorrents', () => {
    it('should score and sort multiple torrents', async () => {
      const torrents: TorrentForScoring[] = [
        {
          title: 'Movie.720p.HDTV',
          size: 4 * 1024 * 1024 * 1024,
          seeders: 10
        },
        {
          title: 'Movie.1080p.BluRay',
          size: 8 * 1024 * 1024 * 1024,
          seeders: 50
        },
        {
          title: 'Movie.2160p.WEB-DL',
          size: 12 * 1024 * 1024 * 1024,
          seeders: 30
        }
      ];

      const scored = await torrentScoringService.scoreTorrents(torrents, 'movie');

      expect(scored).toHaveLength(3);
      // Should be sorted by score descending
      expect(scored[0].score.total).toBeGreaterThanOrEqual(scored[1].score.total);
      expect(scored[1].score.total).toBeGreaterThanOrEqual(scored[2].score.total);
    });
  });

  describe('filterByMinScore', () => {
    it('should filter torrents below minimum score', async () => {
      const torrents: TorrentForScoring[] = [
        {
          title: 'Movie.CAM', // Low quality
          size: 1 * 1024 * 1024 * 1024,
          seeders: 5
        },
        {
          title: 'Movie.1080p.BluRay', // High quality
          size: 8 * 1024 * 1024 * 1024,
          seeders: 50
        }
      ];

      const filtered = await torrentScoringService.filterByMinScore(torrents, 'movie');

      expect(filtered).toHaveLength(1);
      expect(filtered[0].torrent.title).toContain('1080p');
      expect(filtered[0].score.total).toBeGreaterThanOrEqual(60);
    });

    it('should use custom minimum score when provided', async () => {
      const torrents: TorrentForScoring[] = [
        {
          title: 'Movie.720p.WEB-DL',
          size: 5 * 1024 * 1024 * 1024,
          seeders: 20
        }
      ];

      const filtered = await torrentScoringService.filterByMinScore(torrents, 'movie', 90);

      expect(filtered).toHaveLength(0); // Should filter out with high custom threshold
    });
  });

  describe('getBestTorrent', () => {
    it('should return the highest scoring torrent', async () => {
      const torrents: TorrentForScoring[] = [
        {
          title: 'Movie.720p.HDTV',
          size: 4 * 1024 * 1024 * 1024,
          seeders: 10
        },
        {
          title: 'Movie.1080p.BluRay',
          size: 8 * 1024 * 1024 * 1024,
          seeders: 50
        }
      ];

      const best = await torrentScoringService.getBestTorrent(torrents, 'movie');

      expect(best).not.toBeNull();
      expect(best?.torrent.title).toContain('1080p');
    });

    it('should return null for empty array', async () => {
      const best = await torrentScoringService.getBestTorrent([], 'movie');
      expect(best).toBeNull();
    });
  });

  describe('meetsMinimumStandards', () => {
    it('should accept torrents meeting standards', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.1080p.BluRay',
        size: 8 * 1024 * 1024 * 1024,
        seeders: 30
      };

      const meets = await torrentScoringService.meetsMinimumStandards(torrent, 'movie');
      expect(meets).toBe(true);
    });

    it('should reject torrents with no seeders', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.1080p.BluRay',
        size: 8 * 1024 * 1024 * 1024,
        seeders: 0
      };

      const meets = await torrentScoringService.meetsMinimumStandards(torrent, 'movie');
      expect(meets).toBe(false);
    });

    it('should reject torrents below minimum score', async () => {
      const torrent: TorrentForScoring = {
        title: 'Movie.CAM',
        size: 1 * 1024 * 1024 * 1024,
        seeders: 5
      };

      const meets = await torrentScoringService.meetsMinimumStandards(torrent, 'movie');
      expect(meets).toBe(false);
    });

    it('should handle strict size filtering mode', async () => {
      // Override the mock to return strict mode
      (settingsService.getSetting as jest.Mock).mockImplementation((key: string) => {
        if (key === 'torrent_size_filter_mode') {
          return Promise.resolve(mockSetting('strict'));
        }
        const settings: Record<string, string> = {
          'torrent_scoring_quality_weight': '30',
          'torrent_scoring_seeders_weight': '25',
          'torrent_scoring_size_weight': '10',
          'torrent_scoring_source_weight': '10',
          'torrent_scoring_encode_weight': '25',
          'torrent_bulk_min_score': '60',
          'torrent_size_penalty_factor': '0.5',
          'torrent_movie_min_size_gb': '1.5',
          'torrent_movie_max_size_gb': '25',
          'torrent_movie_optimal_size_gb': '8'
        };
        const value = settings[key];
        return Promise.resolve(value ? mockSetting(value) : null);
      });
      torrentScoringService.clearConfigCache();

      const torrent: TorrentForScoring = {
        title: 'Movie.1080p.BluRay',
        size: 0.5 * 1024 * 1024 * 1024, // Too small
        seeders: 50
      };

      const meets = await torrentScoringService.meetsMinimumStandards(torrent, 'movie');
      expect(meets).toBe(false); // Should reject in strict mode
    });
  });

  describe('weight normalization', () => {
    it('should normalize weights if they do not total 100', async () => {
      // Override the mock to return weights that total 135
      (settingsService.getSetting as jest.Mock).mockImplementation((key: string) => {
        const settings: Record<string, string> = {
          'torrent_scoring_quality_weight': '40',
          'torrent_scoring_seeders_weight': '30',
          'torrent_scoring_size_weight': '15',
          'torrent_scoring_source_weight': '15',
          'torrent_scoring_encode_weight': '35', // Total = 135
          'torrent_bulk_min_score': '60',
          'torrent_size_filter_mode': 'soft',
          'torrent_size_penalty_factor': '0.5',
          'torrent_movie_min_size_gb': '1.5',
          'torrent_movie_max_size_gb': '25',
          'torrent_movie_optimal_size_gb': '8',
          'torrent_episode_min_size_gb': '0.3',
          'torrent_episode_max_size_gb': '5',
          'torrent_episode_optimal_size_gb': '1.5',
          'torrent_season_min_size_gb': '5',
          'torrent_season_max_size_gb': '60',
          'torrent_season_optimal_size_gb': '15'
        };
        const value = settings[key];
        return Promise.resolve(value ? mockSetting(value) : null);
      });
      torrentScoringService.clearConfigCache();

      const torrent: TorrentForScoring = {
        title: 'Movie.1080p.BluRay',
        size: 8 * 1024 * 1024 * 1024,
        seeders: 50
      };

      const score = await torrentScoringService.scoreTorrent(torrent, 'movie');

      // Should still produce valid score after normalization
      expect(score.total).toBeGreaterThanOrEqual(0);
      expect(score.total).toBeLessThanOrEqual(100);
    });
  });

  describe('countSeasonsInTitle', () => {
    it.each([
      ['Magnum P I 1980 S01-S08 1080p AMZN WEB-DL', 8],
      ['Magnum P I S01 - S08 REMASTERED BDRip', 8],
      ['Magnum P I (2018) S01-03 1080p', 3],
      ['Show Seasons 1-5 Complete', 5],
      ['Magnum PI 1980 S01 1080p BluRay x264-OFT', 1],
      ['Magnum P I Complete Series', 1],
    ])('%s -> %i', (title, expected) => {
      expect(countSeasonsInTitle(title)).toBe(expected);
    });
  });

  describe('season packs spanning several seasons', () => {
    const GB = 1024 * 1024 * 1024;

    it('sizes a multi-season pack per episode across every season it contains', async () => {
      const pack: TorrentForScoring = { title: 'Magnum P I 1980 S01-S08 1080p AMZN WEB-DL x265', size: 274 * GB, seeders: 11 };

      const score = await torrentScoringService.scoreTorrent(pack, 'season', 18);

      // 274GB / (18 episodes x 8 seasons) = ~1.9GB per episode, not 15GB.
      expect(score.details?.size.reasoning).toMatch(/8 seasons/);
      expect(score.details?.size.reasoning).toMatch(/1\.90GB per episode/);
    });
  });

  describe('show year bonus', () => {
    const GB = 1024 * 1024 * 1024;
    const dated: TorrentForScoring = { title: 'Magnum PI 1980 S01 1080p BluRay x264-OFT', size: 40 * GB, seeders: 10 };
    const undated: TorrentForScoring = { title: 'Magnum PI S01 1080p BluRay x264-OFT', size: 40 * GB, seeders: 10 };

    it("adds a bonus when the title carries the show's year", async () => {
      const [withYear] = await torrentScoringService.scoreTorrents([dated], 'season', 18, 1980);
      const [withoutYear] = await torrentScoringService.scoreTorrents([undated], 'season', 18, 1980);

      expect(withYear.score.yearMatch).toBe(true);
      expect(withYear.score.bonuses).toEqual({ yearMatch: YEAR_MATCH_BONUS });
      expect(withoutYear.score.yearMatch).toBe(false);
      expect(withoutYear.score.bonuses).toBeUndefined();
      expect(withYear.score.total).toBe(Math.min(100, withoutYear.score.total + YEAR_MATCH_BONUS));
    });

    it('accepts a year one off, matching the filter tolerance', async () => {
      const [scored] = await torrentScoringService.scoreTorrents(
        [{ ...dated, title: 'Magnum PI 1981 S01 1080p' }], 'season', 18, 1980
      );
      expect(scored.score.yearMatch).toBe(true);
    });

    it('does not mistake a resolution or codec for a year', async () => {
      const [scored] = await torrentScoringService.scoreTorrents(
        [{ ...undated, title: 'Show S01 2160p x2019' }], 'season', 18, 2019
      );
      expect(scored.score.yearMatch).toBe(false);
    });

    it('reports nothing about years when the show year is unknown', async () => {
      const [scored] = await torrentScoringService.scoreTorrents([dated], 'season', 18);
      expect(scored.score.yearMatch).toBeUndefined();
      expect(scored.score.bonuses).toBeUndefined();
    });

    it('ranks the dated complete-series pack above a year-less single season', async () => {
      // The Magnum P.I. run that picked an ambiguous year-less pack.
      const ranked = await torrentScoringService.scoreTorrents([
        { title: 'Magnum P I S01 1080p AMZN WEBRip DDP5 1 x264-NTb', size: 73 * GB, seeders: 10 },
        { title: 'Magnum P I 1980 S01-S08 1080p AMZN WEB-DL HEVC DDP 2 0 x265-PHOCiS', size: 256 * GB, seeders: 11 },
      ], 'season', 18, 1980);

      expect(ranked[0].torrent.title).toMatch(/PHOCiS/);
    });
  });
});
