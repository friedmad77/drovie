import type { Pool } from 'pg';
import { pool as defaultPool } from '../../shared/database/db';
import { sseManager } from '../../shared/services/sseManager';
import { createServiceLogger } from '../../utils/logger';
import plexSearchService from '../plex/services/plexSearchService';
import { createAvailabilityCheckService } from '../requests/services/availabilityCheckService';
import { extractYearFromRequest } from '../../shared/utils/dateUtils';
import { ArrError, type RadarrMovie, type RadarrQueueItem } from './arr/arrClient';
import { defaultRadarrFactory, radarrClient, type RadarrClientFactory } from './radarrProvider';

const logger = createServiceLogger('RadarrQueueMonitor');

/** How often to poll while something is downloading. */
export const ACTIVE_POLL_MS = 10_000;
/** How often to poll while requests only wait for Radarr to find a release. */
export const IDLE_POLL_MS = 60_000;
/**
 * A waiting (`wanted`) movie that never shows up in the queue can still get a
 * file: an import from disk, or a download that started and finished between
 * two polls. Look at its file this often.
 */
export const WANTED_FILE_CHECK_MS = 5 * 60_000;
/** Webhook bursts (Radarr sends several events per import) share one poll. */
const MIN_GAP_MS = 2_000;

/** A Radarr-handled request that hasn't arrived yet. */
interface InFlightRow {
  id: number;
  tmdb_id: number;
  title: string;
  status: 'wanted' | 'acquiring';
  release_date: string | Date | null;
  year: number | null;
  imdb_id: string | null;
  poster_path: string | null;
  requested_by: string;
  provider_item_id: string;
  provider_progress: string | null;
  provider_size_left_bytes: string | null;
}

/** The `transfer:progress` payload for a Radarr download. */
export interface RadarrProgressPayload {
  requestId: string;
  title: string;
  /** put.io's transfer id; always null for Radarr. Kept so old clients decode the event. */
  transferId: null;
  provider: 'radarr';
  /** Radarr's queue state: downloading, queued, paused, importPending, importing, failedPending, warning, ... */
  status: string;
  progress: number;
  completionProgress: null;
  /** Bytes per second, measured between two polls. 0 until there are two readings. */
  speed: number;
  /** Seconds left, from Radarr's estimate. */
  eta: number | null;
  sizeBytes: number | null;
  sizeLeftBytes: number | null;
  /** Radarr's message when the download client or import reports a problem. */
  errorMessage: string | null;
  isStalled: boolean;
  stalledSince: null;
  timestamp: number;
}

export interface SyncResult {
  /** Requests checked this pass. */
  checked: number;
  /** Requests with a download in Radarr's queue. */
  downloading: number;
  /** Requests whose movie file arrived this pass. */
  imported: number;
}

const toNumber = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(n) ? n : null;
};

/** The queue fields Radarr and Sonarr share. */
export type ArrQueueFields = Pick<RadarrQueueItem,
  'size' | 'sizeleft' | 'estimatedCompletionTime' | 'status' | 'trackedDownloadStatus' | 'trackedDownloadState' | 'errorMessage'>
  & { [key: string]: unknown };

/** Radarr's (or Sonarr's) queue state, collapsed to one word. */
export function queueState(item: ArrQueueFields): string {
  const tracked = item.trackedDownloadState;
  if (tracked && tracked !== 'downloading') return tracked;
  if (item.trackedDownloadStatus === 'warning' || item.trackedDownloadStatus === 'error') return 'warning';
  return item.status || tracked || 'downloading';
}

/** Merge several queue items for one movie or episode (rare: a re-grab while the old one is still listed). */
export function summarizeQueueItems(items: ArrQueueFields[], now: number) {
  const size = items.reduce((sum, i) => sum + (toNumber(i.size) ?? 0), 0);
  const left = items.reduce((sum, i) => sum + (toNumber(i.sizeleft) ?? 0), 0);
  const progress = size > 0 ? Math.max(0, Math.min(100, ((size - left) / size) * 100)) : 0;
  const etaTimes = items
    .map(i => (i.estimatedCompletionTime ? Date.parse(i.estimatedCompletionTime) : NaN))
    .filter(t => Number.isFinite(t));
  const eta = etaTimes.length ? Math.max(0, Math.round((Math.max(...etaTimes) - now) / 1000)) : null;
  const primary = items[0];
  const errorMessage = items.map(i => i.errorMessage).find(m => typeof m === 'string' && m.trim()) ?? null;
  return {
    status: queueState(primary),
    progress: Math.round(progress * 100) / 100,
    sizeBytes: size > 0 ? size : null,
    sizeLeftBytes: size > 0 ? left : null,
    eta,
    errorMessage: errorMessage as string | null,
  };
}

/**
 * Follows Radarr-handled movie requests from `wanted` to `available`:
 *
 * - a request whose movie is in Radarr's queue becomes `acquiring`, and its
 *   progress goes out as `transfer:progress` (the same event put.io uses,
 *   with `provider: 'radarr'` and a null `transferId`);
 * - once Radarr has the file, the request becomes `available` (acquired) and
 *   Drovie checks Plex straight away; `plex_available` only flips through
 *   `updateRequestToAvailable()`, as everywhere else;
 * - an `acquiring` request whose download left the queue without a file goes
 *   back to `wanted`. Radarr keeps searching for it.
 *
 * Polls every 10 seconds while something downloads and every minute
 * otherwise, and only calls Radarr when there are requests to follow.
 */
export class RadarrQueueMonitor {
  private timer: NodeJS.Timeout | null = null;
  private lastPollAt = 0;
  private running = false;
  private syncing: Promise<SyncResult> | null = null;
  /** Last payload per request, replayed to clients that connect mid-download. */
  private readonly lastPayloads = new Map<string, RadarrProgressPayload>();
  /** Previous size-left reading per request, for speed. */
  private readonly lastReading = new Map<string, { left: number; at: number }>();
  /** When each waiting request last had its file looked at. */
  private readonly lastFileCheck = new Map<string, number>();

  constructor(
    private readonly db: Pool = defaultPool,
    private readonly factory: RadarrClientFactory = defaultRadarrFactory,
    private readonly clock: () => number = Date.now,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule(0);
    logger.debug('Radarr queue monitor started');
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * Poll now, for example when Radarr's webhook says something changed.
   * Calls closer together than `MIN_GAP_MS` share one poll.
   */
  pollSoon(): void {
    if (!this.running) return;
    const wait = Math.max(0, this.lastPollAt + MIN_GAP_MS - this.clock());
    this.schedule(wait);
  }

  /** Current progress of every Radarr download, for SSE clients that just connected. */
  getActiveSnapshots(): RadarrProgressPayload[] {
    return [...this.lastPayloads.values()];
  }

  private schedule(delayMs: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      this.timer = null;
      let next = IDLE_POLL_MS;
      try {
        const result = await this.sync();
        if (result.downloading > 0) next = ACTIVE_POLL_MS;
      } catch (error) {
        logger.warn(`Radarr queue check failed: ${(error as Error).message}`);
      }
      if (this.running && !this.timer) this.schedule(next);
    }, delayMs);
    this.timer.unref?.();
  }

  /** One pass. Concurrent callers share the pass already under way. */
  sync(): Promise<SyncResult> {
    if (!this.syncing) {
      this.syncing = this.runSync().finally(() => { this.syncing = null; });
    }
    return this.syncing;
  }

  private async runSync(): Promise<SyncResult> {
    this.lastPollAt = this.clock();
    const result: SyncResult = { checked: 0, downloading: 0, imported: 0 };
    const { rows } = await this.db.query<InFlightRow>(`
      SELECT r.id, r.tmdb_id, r.title, r.status, r.release_date, r.year, r.imdb_id, r.poster_path,
             r.provider_item_id, r.provider_progress, r.provider_size_left_bytes,
             u.username AS requested_by
        FROM requests r
        JOIN users u ON u.id = r.user_id
       WHERE r.acquisition_provider = 'radarr'
         AND r.provider_item_id IS NOT NULL
         AND r.status IN ('wanted', 'acquiring')
         AND r.archived_at IS NULL
    `);
    this.forgetGone(new Set(rows.map(r => String(r.id))));
    if (rows.length === 0) return result;

    const { client } = await radarrClient(this.factory);
    const queue = await client.getQueue();
    const byMovie = new Map<number, RadarrQueueItem[]>();
    for (const item of queue) {
      if (typeof item.movieId !== 'number') continue;
      byMovie.set(item.movieId, [...(byMovie.get(item.movieId) ?? []), item]);
    }

    const now = this.clock();
    const movieCache = new Map<number, RadarrMovie | null>();
    const getMovie = async (movieId: number): Promise<RadarrMovie | null> => {
      if (!movieCache.has(movieId)) {
        try {
          movieCache.set(movieId, await client.getMovie(movieId));
        } catch (error) {
          if (!(error instanceof ArrError && error.kind === 'not_found')) throw error;
          movieCache.set(movieId, null);
        }
      }
      return movieCache.get(movieId) ?? null;
    };

    for (const row of rows) {
      result.checked++;
      const key = String(row.id);
      const movieId = Number.parseInt(row.provider_item_id, 10);
      if (!Number.isFinite(movieId)) continue;
      try {
        const items = byMovie.get(movieId);
        if (items?.length) {
          result.downloading++;
          await this.recordProgress(row, items, now);
          continue;
        }

        // Not in the queue. Look at the file when a download just left the
        // queue, and now and then for requests that are still waiting.
        if (row.status === 'wanted') {
          const last = this.lastFileCheck.get(key) ?? 0;
          if (now - last < WANTED_FILE_CHECK_MS) continue;
          this.lastFileCheck.set(key, now);
        }
        const movie = await getMovie(movieId);
        if (movie?.hasFile) {
          if (await this.markImported(row)) result.imported++;
        } else if (row.status === 'acquiring') {
          await this.backToWanted(row, movie === null);
        }
      } catch (error) {
        logger.warn(`Couldn't follow request ${row.id} ("${row.title}") in Radarr: ${(error as Error).message}`);
      }
    }
    return result;
  }

  private async recordProgress(row: InFlightRow, items: RadarrQueueItem[], now: number): Promise<void> {
    const key = String(row.id);
    const summary = summarizeQueueItems(items, now);

    let speed = 0;
    const previous = this.lastReading.get(key);
    if (summary.sizeLeftBytes !== null) {
      if (previous && now > previous.at && previous.left >= summary.sizeLeftBytes) {
        speed = Math.round((previous.left - summary.sizeLeftBytes) / ((now - previous.at) / 1000));
      }
      this.lastReading.set(key, { left: summary.sizeLeftBytes, at: now });
    }

    const update = await this.db.query<{ status: string; previous_status: string }>(`
      UPDATE requests r
         SET status = CASE WHEN r.status = 'wanted' THEN 'acquiring' ELSE r.status END,
             provider_progress = $2,
             provider_status = $3,
             provider_size_bytes = $4,
             provider_size_left_bytes = $5,
             provider_eta_seconds = $6,
             provider_updated_at = CURRENT_TIMESTAMP
        FROM (SELECT id, status AS previous_status FROM requests WHERE id = $1) prev
       WHERE r.id = prev.id
         AND r.status IN ('wanted', 'acquiring')
       RETURNING r.status, prev.previous_status
    `, [row.id, summary.progress, summary.status, summary.sizeBytes, summary.sizeLeftBytes, summary.eta]);
    if (update.rowCount === 0) return;

    if (update.rows[0].previous_status === 'wanted') {
      logger.info(`Radarr is downloading "${row.title}" (request ${row.id})`);
      this.broadcastStatus(row, 'acquiring');
    }

    const payload: RadarrProgressPayload = {
      requestId: key,
      title: row.title,
      transferId: null,
      provider: 'radarr',
      status: summary.status,
      progress: summary.progress,
      completionProgress: null,
      speed,
      eta: summary.eta,
      sizeBytes: summary.sizeBytes,
      sizeLeftBytes: summary.sizeLeftBytes,
      errorMessage: summary.errorMessage,
      isStalled: false,
      stalledSince: null,
      timestamp: now,
    };
    const last = this.lastPayloads.get(key);
    this.lastPayloads.set(key, payload);
    // Unchanged readings (a paused or queued download) aren't re-sent.
    if (last && last.progress === payload.progress && last.status === payload.status
        && last.eta === payload.eta && last.errorMessage === payload.errorMessage) {
      return;
    }
    sseManager.broadcast('transfer:progress', payload);
  }

  /** The file is in Radarr: the request is acquired. Returns false if another path got there first. */
  private async markImported(row: InFlightRow): Promise<boolean> {
    const update = await this.db.query(`
      UPDATE requests
         SET status = 'available',
             provider_progress = 100,
             provider_status = 'imported',
             provider_size_left_bytes = CASE WHEN provider_size_bytes IS NULL THEN NULL ELSE 0 END,
             provider_eta_seconds = NULL,
             provider_updated_at = CURRENT_TIMESTAMP,
             available_at = COALESCE(available_at, NOW()),
             -- New rows carry NULL here, and the Plex sweeps look for
             -- (status = 'available' AND plex_available = false). Never true:
             -- only updateRequestToAvailable() says the movie is on Plex.
             plex_available = COALESCE(plex_available, false)
       WHERE id = $1 AND status IN ('wanted', 'acquiring')
    `, [row.id]);
    this.forget(String(row.id));
    if (update.rowCount === 0) return false;

    logger.info(`Radarr imported "${row.title}" (request ${row.id}); checking Plex`);
    this.broadcastStatus(row, 'available');
    await this.checkPlex(row);
    return true;
  }

  /**
   * Radarr usually tells Plex about an import itself, so look right away.
   * If Plex hasn't indexed it yet, the scheduler's regular sweep (which
   * includes acquired rows with `plex_available = false`) picks it up.
   */
  private async checkPlex(row: InFlightRow): Promise<void> {
    try {
      const year = extractYearFromRequest({ release_date: row.release_date ?? undefined, year: row.year ?? undefined });
      const onPlex = await plexSearchService.isMovieAvailable(row.title, year, row.tmdb_id);
      if (!onPlex) {
        logger.debug(`"${row.title}" isn't on Plex yet; the scheduler will look again`);
        return;
      }
      await createAvailabilityCheckService(this.db).updateRequestToAvailable({
        id: String(row.id),
        tmdb_id: row.tmdb_id,
        title: row.title,
        status: 'available',
        content_type: 'movie',
        release_date: row.release_date ?? undefined,
        year: row.year ?? undefined,
        imdb_id: row.imdb_id ?? undefined,
        requested_by: row.requested_by,
        poster_path: row.poster_path ?? undefined,
      }, 'Radarr import');
    } catch (error) {
      logger.warn(`Plex check after Radarr import failed for request ${row.id}: ${(error as Error).message}`);
    }
  }

  /** The download left the queue with no file (failed, removed or blocklisted). Radarr searches again. */
  private async backToWanted(row: InFlightRow, movieGone: boolean): Promise<void> {
    const update = await this.db.query(`
      UPDATE requests
         SET status = 'wanted',
             provider_progress = NULL,
             provider_status = NULL,
             provider_size_bytes = NULL,
             provider_size_left_bytes = NULL,
             provider_eta_seconds = NULL,
             provider_updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'acquiring'
    `, [row.id]);
    this.forget(String(row.id));
    if (update.rowCount === 0) return;
    logger.info(movieGone
      ? `"${row.title}" (request ${row.id}) is no longer in Radarr; marked waiting again`
      : `Radarr's download of "${row.title}" (request ${row.id}) ended without a file; Radarr will keep searching`);
    this.broadcastStatus(row, 'wanted');
  }

  private broadcastStatus(row: InFlightRow, status: 'wanted' | 'acquiring' | 'available'): void {
    sseManager.broadcast('request:changed', {
      changeType: 'update',
      requestId: String(row.id),
      tmdbId: row.tmdb_id,
      contentType: 'movie',
      title: row.title,
      status,
      source: 'Radarr',
      timestamp: this.clock(),
    });
  }

  private forget(key: string): void {
    this.lastPayloads.delete(key);
    this.lastReading.delete(key);
    this.lastFileCheck.delete(key);
  }

  private forgetGone(live: Set<string>): void {
    for (const key of [...this.lastPayloads.keys(), ...this.lastReading.keys(), ...this.lastFileCheck.keys()]) {
      if (!live.has(key)) this.forget(key);
    }
  }
}

export const radarrQueueMonitor = new RadarrQueueMonitor();
