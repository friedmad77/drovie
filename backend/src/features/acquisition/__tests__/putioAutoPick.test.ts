/**
 * put.io auto-pick: which requests it covers, which releases it will send,
 * and that every skip leaves the request wanted for an admin.
 */
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));

const mockQuery = jest.fn();
jest.mock('../../../shared/database/db', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));

const mockBroadcast = jest.fn();
jest.mock('../../../shared/services/sseManager', () => ({ sseManager: { broadcast: (...args: unknown[]) => mockBroadcast(...args) } }));

const mockGetDownloadProvider = jest.fn();
const mockGetSetting = jest.fn();
jest.mock('../../admin/services/settingsService', () => ({
  __esModule: true,
  default: {
    getDownloadProvider: (...args: unknown[]) => mockGetDownloadProvider(...args),
    getSetting: (...args: unknown[]) => mockGetSetting(...args),
  },
}));

const mockSearch = jest.fn();
const mockSelect = jest.fn();
jest.mock('../../torrents/services/torrentSearchService', () => ({
  __esModule: true,
  default: {
    searchForRequest: (...args: unknown[]) => mockSearch(...args),
    selectBestTorrent: (...args: unknown[]) => mockSelect(...args),
    delay: () => Promise.resolve(),
  },
}));

const mockStartDownload = jest.fn();
jest.mock('../putioProvider', () => ({
  putioProvider: { startDownload: (...args: unknown[]) => mockStartDownload(...args) },
}));

jest.mock('../../torrents/utils/screenerFlag', () => ({ syncScreenerFlag: jest.fn().mockResolvedValue(undefined) }));

import { autoPickRejection, autoPickRelease, chooseAutoPick, namesSingleEpisode } from '../putioAutoPick';
import type { SelectedTorrent } from '../../torrents/services/torrentSearchService';

const release = (title: string, total: number, seeders = 50, warnings?: string[]): SelectedTorrent => ({
  title, size: 8e9, seeders, leechers: 0, downloadUrl: `magnet:?xt=${encodeURIComponent(title)}`, tracker: 't',
  score: { total, breakdown: { quality: 0, seeders: 0, size: 0, source: 0 } }, confidence: 'high', warnings, index: 0,
});

const guards = { minScore: 60 };

describe('auto-pick gates', () => {
  it('takes the highest-scoring release that passes every gate', () => {
    const scored = [
      release('Movie.2024.2160p.WEB-DL-X', 85, 2, ['Very low seeders (2)']),
      release('Movie.2024.1080p.BluRay.x264-X', 80, 40, ['File size too large (40.0GB > 25GB)']),
      release('Movie.2024.1080p.WEB-DL-X', 72),
      release('Movie.2024.720p.WEB-DL-X', 65),
    ];
    expect(chooseAutoPick(scored, guards)?.title).toBe('Movie.2024.1080p.WEB-DL-X');
  });

  it('explains each rejection', () => {
    expect(autoPickRejection(release('A', 59), guards)).toBe('score 59 is below 60');
    expect(autoPickRejection(release('A', 70, 50, ['Very low seeders (3)']), guards)).toBe('Very low seeders (3)');
    expect(autoPickRejection(release('Movie.2024.1080p', 70), guards)).toBeNull();
  });

  it('passes over screeners only when Screeners is set to never auto-pick', () => {
    const scored = [release('Movie.2024.DVDSCR.x264-X', 80), release('Movie.2024.1080p.WEB-DL-X', 70)];
    expect(chooseAutoPick(scored, guards)?.title).toBe('Movie.2024.DVDSCR.x264-X');
    expect(chooseAutoPick(scored, { ...guards, skipScreeners: true })?.title).toBe('Movie.2024.1080p.WEB-DL-X');
  });

  it('only accepts a release naming exactly the requested episode', () => {
    expect(namesSingleEpisode('Show.S01E05.1080p.WEB', 1, 5)).toBe(true);
    expect(namesSingleEpisode('Show 1x05 720p', 1, 5)).toBe(true);
    expect(namesSingleEpisode('Show.S01E15.1080p', 1, 5)).toBe(false);
    expect(namesSingleEpisode('Show.S01E05E06.1080p', 1, 5)).toBe(false);
    expect(namesSingleEpisode('Show.S01E05-E06.1080p', 1, 5)).toBe(false);
    expect(namesSingleEpisode('Show.S01.COMPLETE.1080p', 1, 5)).toBe(false);
    expect(namesSingleEpisode('Show.S11E05.1080p', 1, 5)).toBe(false);
    expect(autoPickRejection(release('Show.S01.1080p.WEB', 80), guards, { season: 1, episode: 5 })).toBe('not a single-episode release');
  });
});

describe('autoPickRelease', () => {
  type Row = Record<string, unknown> & { status: string; is_admin: boolean; auto_approve_movies: boolean };
  const movieRow: Row = {
    id: 7, title: 'Movie', year: 2024, tmdb_id: 550, imdb_id: 'tt1', content_type: 'movie', status: 'wanted',
    acquisition_provider: null, season_number: null, episode_number: null, episode_title: null,
    is_admin: false, auto_approve_movies: true, auto_approve_tv: false, show_title: null, show_year: null,
  };
  let settings: Record<string, string>;
  let row: Row | undefined;
  let pickedThisHour: number;
  let claimed: boolean;

  beforeEach(() => {
    settings = { torrent_auto_pick_movies: 'auto_approved', torrent_auto_pick_tv: 'off', torrent_bulk_min_score: '60', torrent_auto_pick_max_per_hour: '10' };
    row = { ...movieRow };
    pickedThisHour = 0;
    claimed = true;
    mockQuery.mockReset().mockImplementation(async (sql: string) => {
      if (sql.includes('FROM requests r')) return { rows: row ? [row] : [] };
      if (sql.includes('COUNT(*)')) return { rows: [{ count: pickedThisHour }] };
      if (sql.includes('auto_pick_attempted_at = CURRENT_TIMESTAMP')) return { rowCount: claimed ? 1 : 0, rows: [] };
      return { rowCount: 1, rows: [] };
    });
    mockBroadcast.mockReset();
    mockGetDownloadProvider.mockReset().mockResolvedValue('putio');
    mockGetSetting.mockReset().mockImplementation(async (key: string) => (key in settings ? { value: settings[key] } : null));
    mockSearch.mockReset().mockResolvedValue({ torrents: [{ title: 'x' }], searchQuery: 'q' });
    mockSelect.mockReset().mockResolvedValue({ selected: null, allScored: [release('Movie.2024.1080p.WEB-DL-X', 78)] });
    mockStartDownload.mockReset().mockResolvedValue({ outcome: 'started', transfer: { id: 99, status: 'IN_QUEUE', progress: 0 }, progress: null });
  });

  it('sends the top release to put.io and records it', async () => {
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: true, release: 'Movie.2024.1080p.WEB-DL-X', score: 78, outcome: 'started' });
    expect(mockStartDownload).toHaveBeenCalledWith({ requestId: '7', contentType: 'movie', release: { url: 'magnet:?xt=Movie.2024.1080p.WEB-DL-X' } });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('auto_picked_release = $2'), [7, 'Movie.2024.1080p.WEB-DL-X', 78]);
    expect(mockBroadcast).toHaveBeenCalledWith('request:changed', expect.objectContaining({ requestId: '7', newStatus: 'acquiring' }));
  });

  it('is off by default', async () => {
    settings.torrent_auto_pick_movies = 'off';
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: false, reason: 'off' });
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('only covers auto-approved users and admins in that mode', async () => {
    row!.auto_approve_movies = false;
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: false, reason: 'user_not_auto_approved' });
    row!.is_admin = true;
    await expect(autoPickRelease(7)).resolves.toMatchObject({ picked: true });
  });

  it('covers everyone in that mode', async () => {
    settings.torrent_auto_pick_movies = 'everyone';
    row!.auto_approve_movies = false;
    await expect(autoPickRelease(7)).resolves.toMatchObject({ picked: true });
  });

  it('does nothing unless put.io is "Download with" for that type', async () => {
    mockGetDownloadProvider.mockResolvedValue('radarr');
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: false, reason: 'not_putio' });
  });

  it('leaves a request that is no longer wanted alone', async () => {
    row!.status = 'acquiring';
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: false, reason: 'not_wanted' });
  });

  it('stops at the hourly cap', async () => {
    pickedThisHour = 10;
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: false, reason: 'hourly_cap' });
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('skips a request another detector is already picking', async () => {
    claimed = false;
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: false, reason: 'busy' });
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('leaves the request wanted when nothing clears the bar', async () => {
    mockSelect.mockResolvedValue({ selected: null, allScored: [release('Movie.2024.720p', 55)] });
    await expect(autoPickRelease(7)).resolves.toMatchObject({ picked: false, reason: 'no_acceptable_release' });
    expect(mockStartDownload).not.toHaveBeenCalled();
  });

  it('reports a put.io failure instead of throwing', async () => {
    mockStartDownload.mockRejectedValue(new Error('put.io is down'));
    await expect(autoPickRelease(7)).resolves.toEqual({ picked: false, reason: 'failed', detail: 'put.io is down' });
  });

  it('searches an episode by show and number and needs a single-episode release', async () => {
    settings.torrent_auto_pick_tv = 'everyone';
    row = { ...movieRow, content_type: 'episode', season_number: 2, episode_number: 3, show_title: 'Show', show_year: 2020 };
    mockSelect.mockResolvedValue({ selected: null, allScored: [release('Show.S02.COMPLETE.1080p', 90), release('Show.S02E03.1080p.WEB', 70)] });
    await expect(autoPickRelease(7)).resolves.toMatchObject({ picked: true, release: 'Show.S02E03.1080p.WEB' });
    expect(mockSearch).toHaveBeenCalledWith(expect.objectContaining({ type: 'episode', title: 'Show S02E03', show_name: 'Show', season_number: 2, episode_number: 3, year: 2020 }));
    expect(mockStartDownload).toHaveBeenCalledWith(expect.objectContaining({ contentType: 'episode' }));
  });
});
