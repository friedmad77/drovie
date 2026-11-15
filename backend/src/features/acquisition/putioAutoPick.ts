import { pool } from '../../shared/database/db';
import { sseManager } from '../../shared/services/sseManager';
import { createServiceLogger } from '../../utils/logger';
import settingsService from '../admin/services/settingsService';
import torrentSearchService, { type RequestItem, type SelectedTorrent, type TorrentResult } from '../torrents/services/torrentSearchService';
import { isScreenerTitle } from '../torrents/utils/screenerDetection';
import { syncScreenerFlag } from '../torrents/utils/screenerFlag';
import { putioProvider } from './putioProvider';
import type { AcquisitionContentType } from './types';

const logger = createServiceLogger('PutioAutoPick');

/**
 * Auto-pick for put.io: instead of waiting for an admin to choose a Jackett
 * release, Drovie sends the top-scoring one to put.io itself.
 *
 * Off by default, set per media type (`torrent_auto_pick_movies` / `_tv`):
 * `auto_approved` covers admins and users with auto-approve for that type
 * (the same per-user flags Radarr/Sonarr mode uses), `everyone` covers all.
 *
 * Runs when a request is created and again on every scheduled source check,
 * so a movie that isn't out yet is picked once a good release appears. A
 * request that finds nothing good enough just stays `wanted` for an admin.
 *
 * Guards, because an automatic pick on public trackers can grab junk: the
 * release must reach `torrent_bulk_min_score` and carry no scorer warnings
 * (size out of range, or under 3 seeders; seeders also weigh in the score),
 * and for an episode name exactly that one episode (season packs stay a
 * manual pick). Screeners follow Release rules › Screeners
 * (`torrent_screeners`: allow, no_auto_pick, or skip; skip is applied by the
 * search filter). CAMs and the like are the Indexer's "Skip releases
 * containing" words, which drop them before scoring for manual and automatic
 * picks alike. At most `torrent_auto_pick_max_per_hour` picks happen per hour.
 */

export type AutoPickMode = 'off' | 'auto_approved' | 'everyone';

const MODE_KEYS: Record<AcquisitionContentType, string> = {
  movie: 'torrent_auto_pick_movies',
  episode: 'torrent_auto_pick_tv',
};

/** How long an attempt holds a request, so two detectors can't pick it at once. */
const ATTEMPT_LEASE_MINUTES = 5;

export type AutoPickSkipReason =
  | 'not_found'
  | 'not_wanted'
  | 'not_putio'
  | 'off'
  | 'user_not_auto_approved'
  | 'hourly_cap'
  | 'busy'
  | 'no_acceptable_release'
  | 'failed';

export type AutoPickOutcome =
  | { picked: true; release: string; score: number; outcome: 'started' | 'already_in_progress' }
  | { picked: false; reason: AutoPickSkipReason; detail?: string };

export interface AutoPickGuards {
  minScore: number;
  /** Release rules › Screeners is 'no_auto_pick': shown in search, never auto-picked. */
  skipScreeners?: boolean;
}

export function parseAutoPickMode(value: string | null | undefined): AutoPickMode {
  return value === 'auto_approved' || value === 'everyone' ? value : 'off';
}

function positiveInt(value: string | null | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

async function readSetting(key: string): Promise<string | undefined> {
  const setting = await settingsService.getSetting(key);
  return setting?.value ?? undefined;
}

/** True when the title names this one episode (S01E05 or 1x05), not a pack or a multi-episode release. */
export function namesSingleEpisode(title: string, season: number, episode: number): boolean {
  const s = String(season);
  const e = String(episode);
  const sxe = new RegExp(`(?:^|[^a-z0-9])s0*${s}[ ._-]?e0*${e}(?![0-9])(?![ ._-]?e[0-9])(?!-e?[0-9])`, 'i');
  const nxn = new RegExp(`(?:^|[^a-z0-9])0*${s}x0*${e}(?![0-9])(?!-[0-9])`, 'i');
  return sxe.test(title) || nxn.test(title);
}

/**
 * Why a scored release can't be auto-picked, or null when it can. Pure, so
 * the gates can be tested without Jackett.
 */
export function autoPickRejection(
  candidate: Pick<SelectedTorrent, 'title' | 'score' | 'warnings'>,
  guards: AutoPickGuards,
  episode?: { season: number; episode: number },
): string | null {
  if (candidate.score.total < guards.minScore) return `score ${candidate.score.total} is below ${guards.minScore}`;
  if (candidate.warnings && candidate.warnings.length > 0) return candidate.warnings.join('; ');
  if (guards.skipScreeners && isScreenerTitle(candidate.title)) return 'screener (Screeners is set to never auto-pick)';
  if (episode && !namesSingleEpisode(candidate.title, episode.season, episode.episode)) return 'not a single-episode release';
  return null;
}

/** The highest-scoring release that passes every gate. `scored` is sorted best first. */
export function chooseAutoPick(
  scored: SelectedTorrent[],
  guards: AutoPickGuards,
  episode?: { season: number; episode: number },
): SelectedTorrent | null {
  return scored.find(candidate => autoPickRejection(candidate, guards, episode) === null) ?? null;
}

interface AutoPickRow {
  id: number | string;
  title: string;
  year: number | null;
  tmdb_id: number | null;
  imdb_id: string | null;
  content_type: string | null;
  status: string;
  acquisition_provider: string | null;
  season_number: number | null;
  episode_number: number | null;
  episode_title: string | null;
  is_admin: boolean | null;
  auto_approve_movies: boolean | null;
  auto_approve_tv: boolean | null;
  show_title: string | null;
  show_year: string | number | null;
}

function toRequestItem(row: AutoPickRow, contentType: AcquisitionContentType): RequestItem {
  if (contentType === 'episode') {
    const season = String(row.season_number).padStart(2, '0');
    const episode = String(row.episode_number).padStart(2, '0');
    return {
      id: Number(row.id),
      type: 'episode',
      tmdb_id: 0,
      title: `${row.show_title} S${season}E${episode}`,
      year: row.show_year ? Number(row.show_year) : undefined,
      show_name: row.show_title ?? undefined,
      season_number: row.season_number ?? undefined,
      episode_number: row.episode_number ?? undefined,
      episode_title: row.episode_title || undefined,
    };
  }
  return {
    id: Number(row.id),
    type: 'movie',
    tmdb_id: row.tmdb_id || 0,
    title: row.title,
    year: row.year ? Number(row.year) : undefined,
    imdb_id: row.imdb_id || undefined,
  };
}

/**
 * Try to auto-pick a release for one request. Never throws: every skip and
 * failure comes back as a reason, and the request is left `wanted`.
 */
export async function autoPickRelease(
  requestId: number | string,
  options: { source?: string; torrents?: TorrentResult[] } = {},
): Promise<AutoPickOutcome> {
  const source = options.source ?? 'AutoPick';
  try {
    const { rows } = await pool.query<AutoPickRow>(`
      SELECT r.id, r.title, r.year, r.tmdb_id, r.imdb_id, r.content_type, r.status, r.acquisition_provider,
             r.season_number, r.episode_number, r.episode_title,
             u.is_admin, u.auto_approve_movies, u.auto_approve_tv,
             ts.show_title, EXTRACT(YEAR FROM ts.first_air_date) AS show_year
      FROM requests r
      LEFT JOIN users u ON u.id = r.user_id
      LEFT JOIN tv_shows ts ON ts.id = r.show_id
      WHERE r.id = $1
    `, [requestId]);
    const row = rows[0];
    if (!row) return { picked: false, reason: 'not_found' };

    const contentType: AcquisitionContentType | null =
      (row.content_type ?? 'movie') === 'movie' ? 'movie' : row.content_type === 'episode' ? 'episode' : null;
    if (!contentType) return { picked: false, reason: 'not_found' };
    if (row.status !== 'wanted' || row.acquisition_provider) return { picked: false, reason: 'not_wanted' };
    if (contentType === 'episode' && (!row.show_title || row.season_number == null || row.episode_number == null)) {
      return { picked: false, reason: 'not_found', detail: 'episode is missing its show or number' };
    }

    if (await settingsService.getDownloadProvider(contentType) !== 'putio') return { picked: false, reason: 'not_putio' };

    const mode = parseAutoPickMode(await readSetting(MODE_KEYS[contentType]));
    if (mode === 'off') return { picked: false, reason: 'off' };
    if (mode === 'auto_approved') {
      const trusted = row.is_admin === true
        || (contentType === 'movie' ? row.auto_approve_movies === true : row.auto_approve_tv === true);
      if (!trusted) return { picked: false, reason: 'user_not_auto_approved' };
    }

    const [minScoreValue, maxPerHourValue, screenersValue] = await Promise.all([
      readSetting('torrent_bulk_min_score'),
      readSetting('torrent_auto_pick_max_per_hour'),
      readSetting('torrent_screeners'),
    ]);
    const guards: AutoPickGuards = {
      minScore: positiveInt(minScoreValue, 60),
      skipScreeners: screenersValue === 'no_auto_pick',
    };
    const maxPerHour = positiveInt(maxPerHourValue, 10);

    const recent = await pool.query(
      `SELECT COUNT(*)::int AS count FROM requests WHERE auto_picked_at > CURRENT_TIMESTAMP - INTERVAL '1 hour'`,
    );
    if ((recent.rows[0]?.count ?? 0) >= maxPerHour) {
      logger.info(`Skipped auto-pick for "${row.title}": ${maxPerHour} releases already auto-picked this hour`);
      return { picked: false, reason: 'hourly_cap' };
    }

    // Claim the request so a concurrent detector (creation hook, source
    // check, another tab's refresh) doesn't search and pick it twice.
    const claimed = await pool.query(`
      UPDATE requests SET auto_pick_attempted_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND status = 'wanted' AND acquisition_provider IS NULL
        AND (auto_pick_attempted_at IS NULL
             OR auto_pick_attempted_at < CURRENT_TIMESTAMP - INTERVAL '${ATTEMPT_LEASE_MINUTES} minutes')
      RETURNING id
    `, [requestId]);
    if (claimed.rowCount === 0) return { picked: false, reason: 'busy' };

    const item = toRequestItem(row, contentType);
    const torrents = options.torrents ?? (await torrentSearchService.searchForRequest(item)).torrents;
    const { allScored } = await torrentSearchService.selectBestTorrent(torrents, item);
    const episode = contentType === 'episode'
      ? { season: Number(row.season_number), episode: Number(row.episode_number) }
      : undefined;
    const chosen = chooseAutoPick(allScored, guards, episode);
    if (!chosen) {
      const top = allScored[0];
      const detail = top ? `best was "${top.title}": ${autoPickRejection(top, guards, episode)}` : 'no releases found';
      logger.info(`No release auto-picked for "${row.title}" (${detail})`);
      return { picked: false, reason: 'no_acceptable_release', detail };
    }

    const started = await putioProvider.startDownload({
      requestId: String(row.id),
      contentType,
      release: { url: chosen.downloadUrl },
    });
    await syncScreenerFlag(pool, row.id, chosen.title);
    await pool.query(
      `UPDATE requests SET auto_picked_at = CURRENT_TIMESTAMP, auto_picked_release = $2, auto_picked_score = $3 WHERE id = $1`,
      [row.id, chosen.title, Math.round(chosen.score.total)],
    );

    if (started.progress) {
      sseManager.broadcast('transfer:progress', {
        requestId: String(row.id),
        title: row.title,
        ...started.progress,
        timestamp: Date.now(),
      });
    }
    sseManager.broadcast('request:changed', {
      changeType: 'update',
      requestId: String(row.id),
      previousStatus: 'wanted',
      newStatus: 'acquiring',
      title: row.title,
      contentType,
      source,
      timestamp: Date.now(),
    });

    logger.info(`Auto-picked "${chosen.title}" (score ${Math.round(chosen.score.total)}) for "${row.title}" [${source}]`);
    return { picked: true, release: chosen.title, score: Math.round(chosen.score.total), outcome: started.outcome };
  } catch (error) {
    logger.warn(`Auto-pick failed for request ${requestId}; left wanted: ${(error as Error).message}`);
    return { picked: false, reason: 'failed', detail: (error as Error).message };
  }
}

/** Whether either media type has auto-pick on, so callers can skip work cheaply. */
export async function isAutoPickEnabled(): Promise<boolean> {
  try {
    const [movies, tv] = await Promise.all([readSetting(MODE_KEYS.movie), readSetting(MODE_KEYS.episode)]);
    return parseAutoPickMode(movies) !== 'off' || parseAutoPickMode(tv) !== 'off';
  } catch {
    return false;
  }
}

/**
 * Auto-pick for requests that were just created, in the background and one
 * at a time (each is a Jackett search). Never throws, never blocks the caller.
 */
export function autoPickNewRequests(requestIds: Array<number | string>, source = 'NewRequest'): void {
  if (requestIds.length === 0) return;
  void (async () => {
    if (!(await isAutoPickEnabled())) return;
    for (const [index, id] of requestIds.entries()) {
      if (index > 0) await torrentSearchService.delay();
      const result = await autoPickRelease(id, { source });
      if (!result.picked && result.reason === 'hourly_cap') break;
    }
  })().catch(error => logger.warn('Background auto-pick failed:', error));
}
