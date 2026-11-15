import torrentFilteringService, { RawJackettResult } from '../torrentFilteringService';
import settingsService from '../../../admin/services/settingsService';

jest.mock('../../../admin/services/settingsService');
jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  })
}));

const mockedSettings = settingsService as jest.Mocked<typeof settingsService>;

const buildRaw = (title: string, seeders = 100): RawJackettResult => ({
  Title: title,
  Size: 5e9,
  Seeders: seeders,
  Peers: seeders + 5,
  Link: 'http://example/download',
  Tracker: 'TestTracker'
});

const DEFAULT_EXCLUDE_TERMS = ['cam', 'hc', 'hdcam', 'hdts', 'tc', 'telesync', 'ts'];

describe('TorrentFilteringService - excluded terms', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockedSettings.getJackettConfig as jest.Mock).mockResolvedValue({
      minSeeders: 1,
      excludeTerms: DEFAULT_EXCLUDE_TERMS
    });
  });

  // Reproduces the reported bug: "TELESYNC" glued to the codec tag ("TELESYNCx264")
  // slipped through the exclude filter because \btelesync\b found no word boundary
  // between the "C" of TELESYNC and the "x" of x264.
  it('excludes a torrent where the term is glued to a codec tag (TELESYNCx264)', async () => {
    const raw = [buildRaw('Masters of the Universe 2026 1080p WEBRIP TELESYNCx264-DKS')];

    const { results, stats } = await torrentFilteringService.filterTorrents(raw, {
      contentType: 'movie' // no movieTitle => content match auto-passes, isolating the terms filter
    });

    expect(stats.filteredByExcludedTerms).toBe(1);
    expect(results).toHaveLength(0);
  });

  // Regression: a term that itself contains a release-tag substring ("dts" inside
  // "hdts") must not be broken by tag normalization.
  it('excludes a term that contains a release-tag substring (HDTS, separated)', async () => {
    const raw = [buildRaw('Scary Movie 2026 V2 720p HDTS x264-DKS')];

    const { results, stats } = await torrentFilteringService.filterTorrents(raw, {
      contentType: 'movie'
    });

    expect(stats.filteredByExcludedTerms).toBe(1);
    expect(results).toHaveLength(0);
  });

  it('excludes such a term even when glued to a codec tag (HDTSx264)', async () => {
    const raw = [buildRaw('Scary Movie 2026 V2 720p HDTSx264-DKS')];

    const { results, stats } = await torrentFilteringService.filterTorrents(raw, {
      contentType: 'movie'
    });

    expect(stats.filteredByExcludedTerms).toBe(1);
    expect(results).toHaveLength(0);
  });

  it('still excludes terms surrounded by separators (CAM x264)', async () => {
    const raw = [buildRaw('Masters of the Universe 2026 804p CAM x264-DKS')];

    const { results, stats } = await torrentFilteringService.filterTorrents(raw, {
      contentType: 'movie'
    });

    expect(stats.filteredByExcludedTerms).toBe(1);
    expect(results).toHaveLength(0);
  });

  it('does NOT exclude a real word that merely starts with a short term ("camera")', async () => {
    const raw = [buildRaw('Masters of the Universe 2026 1080p Behind the Camera WEB-DL')];

    const { results, stats } = await torrentFilteringService.filterTorrents(raw, {
      contentType: 'movie'
    });

    expect(stats.filteredByExcludedTerms).toBe(0);
    expect(results).toHaveLength(1);
  });

  it('keeps a clean release that contains no excluded terms', async () => {
    const raw = [buildRaw('Masters of the Universe 2026 1080p WEB-DL x264-GROUP')];

    const { results, stats } = await torrentFilteringService.filterTorrents(raw, {
      contentType: 'movie'
    });

    expect(stats.filteredByExcludedTerms).toBe(0);
    expect(results).toHaveLength(1);
  });
});

describe('TorrentFilteringService - Screeners setting', () => {
  const screener = buildRaw('Movie 2026 DVDScr x264-GRP');
  const regular = buildRaw('Movie 2026 1080p WEB-DL x264-SCR');

  beforeEach(() => {
    jest.clearAllMocks();
    (mockedSettings.getJackettConfig as jest.Mock).mockResolvedValue({ minSeeders: 1, excludeTerms: [] });
  });

  it('keeps screeners when set to allow (the default)', async () => {
    (mockedSettings.getSetting as jest.Mock).mockResolvedValue({ value: 'allow' });
    const { results } = await torrentFilteringService.filterTorrents([screener, regular], { contentType: 'movie' });
    expect(results).toHaveLength(2);
  });

  it('keeps screeners in search when only auto-pick skips them', async () => {
    (mockedSettings.getSetting as jest.Mock).mockResolvedValue({ value: 'no_auto_pick' });
    const { results } = await torrentFilteringService.filterTorrents([screener, regular], { contentType: 'movie' });
    expect(results).toHaveLength(2);
  });

  it('drops screeners, and only screeners, when set to skip', async () => {
    (mockedSettings.getSetting as jest.Mock).mockResolvedValue({ value: 'skip' });
    const { results, stats, decisions } = await torrentFilteringService.filterTorrents([screener, regular], { contentType: 'movie' });
    expect(results.map(r => r.title)).toEqual(['Movie 2026 1080p WEB-DL x264-SCR']);
    expect(stats.filteredByExcludedTerms).toBe(1);
    expect(decisions.find(d => d.torrentTitle === screener.Title)?.filters.excludedTerms.matchedTerm).toBe('screener');
  });
});
