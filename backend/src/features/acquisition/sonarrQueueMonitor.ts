import type { Pool } from 'pg';
import { pool as defaultPool } from '../../shared/database/db';
import { sseManager } from '../../shared/services/sseManager';
import { createServiceLogger } from '../../utils/logger';
import { createAvailabilityCheckService } from '../requests/services/availabilityCheckService';
import { reconcileEpisodeRequestsForShow } from '../webhooks/services/tvRequestReconciler';
import type { SonarrEpisode, SonarrQueueItem } from './arr/arrClient';
import { ACTIVE_POLL_MS, IDLE_POLL_MS, WANTED_FILE_CHECK_MS, summarizeQueueItems } from './radarrQueueMonitor';
import { defaultSonarrFactory, sonarrClient, type SonarrClientFactory } from './sonarrProvider';

const logger = createServiceLogger('SonarrQueueMonitor');

/** Webhook bursts (Sonarr sends several events per import) share one poll. */
const MIN_GAP_MS = 2_000;
/** Statuses a Plex check after import may flip, as in the Plex webhook. */
const MATCHABLE_STATUSES = ['acquiring', 'wanted'];

/** A Sonarr-handled episode request that hasn't arrived yet. */
interface InFlightRow {
  id: number;
  title: string;
  status: 'wanted' | 'acquiring';
  show_tmdb_id: number | null;
  provider_item_id: string;
}

/** The `transfer:progress` payload for a Sonarr download of one episode. */
export interface SonarrProgressPayload {
  requestId: string;
  title: string;
  /** put.io's transfer id; always null for Sonarr. Kept so old clients decode the event. */
  transferId: null;
  provider: 'sonarr';
  /** Sonarr's queue state: downloading, queued, paused, importPending, importing, warning, ... */
  status: string;
  progress: number;
  completionProgress: null;
  /** Bytes per second, measured between two polls. 0 until there are two readings. */
  speed: number;
  eta: number | null;
  sizeBytes: number | null;
  sizeLeftBytes: number | null;
  errorMessage: string | null;
  isStalled: boolean;
  stalledSince: null;
  timestamp: number;
}

export interface SonarrSyncResult {
  checked: number;
  downloading: number;
  imported: number;
}

/**
 * Follows Sonarr-handled episode requests from `wanted` to `available`, the
 * same way `RadarrQueueMonitor` follows movies:
 *
 * - an episode in Sonarr's queue becomes `acquiring` and its progress goes out
 *   as `transfer:progress` with `provider: 'sonarr'` and a null `transferId`.
 *   A season pack lists each episode separately, so every request follows its
 *   own queue record;
 * - once Sonarr has the episode's file, the request becomes `available`
 *   (acquired, `plex_available` left false) and Drovie looks for it in Plex's
 *   synced episodes straight away; the Plex sweeps and webhook pick up the rest;
 * - an `acquiring` request whose download left the queue without a file goes
 *   back to `wanted`, and Sonarr keeps looking.
 *
 * Only requests with a Sonarr episode id are followed. Those covered by a
 * whole-season fallback have none and become available through Plex alone.
 */
export class SonarrQueueMonitor {
  private timer: NodeJS.Timeout | null = null;
  private lastPollAt = 0;
  private running = false;
  private syncing: Promise<SonarrSyncResult> | null = null;
  private readonly lastPayloads = new Map<string, SonarrProgressPayload>();
  private readonly lastReading = new Map<string, { left: number; at: number }>();
  private readonly lastFileCheck = new Map<string, number>();

  constructor(
    private readonly db: Pool = defaultPool,
    private readonly factory: SonarrClientFactory = defaultSonarrFactory,
    private readonly clock: () => number = Date.now,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule(0);
    logger.debug('Sonarr queue monitor started');
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Poll now, for example when Sonarr's webhook says something changed. */
  pollSoon(): void {
    if (!this.running) return;
    const wait = Math.max(0, this.lastPollAt + MIN_GAP_MS - this.clock());
    this.schedule(wait);
  }

  /** Current progress of every Sonarr download, for SSE clients that just connected. */
  getActiveSnapshots(): SonarrProgressPayload[] {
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
        logger.warn(`Sonarr queue check failed: ${(error as Error).message}`);
      }
      if (this.running && !this.timer) this.schedule(next);
    }, delayMs);
    this.timer.unref?.();
  }

  /** One pass. Concurrent callers share the pass already under way. */
  sync(): Promise<SonarrSyncResult> {
    if (!this.syncing) {
      this.syncing = this.runSync().finally(() => { this.syncing = null; });
    }
    return this.syncing;
  }

  private async runSync(): Promise<SonarrSyncResult> {
    this.lastPollAt = this.clock();
    const result: SonarrSyncResult = { checked: 0, downloading: 0, imported: 0 };
    const { rows } = await this.db.query<InFlightRow>(`
      SELECT r.id, r.title, r.status, r.provider_item_id,
             COALESCE(r.tmdb_id, ts.tmdb_id) AS show_tmdb_id
        FROM requests r
        LEFT JOIN tv_shows ts ON ts.id = r.show_id
       WHERE r.acquisition_provider = 'sonarr'
         AND r.content_type = 'episode'
         AND r.provider_item_id IS NOT NULL
         AND r.status IN ('wanted', 'acquiring')
         AND r.archived_at IS NULL
    `);
    this.forgetGone(new Set(rows.map(r => String(r.id))));
    if (rows.length === 0) return result;

    const { client } = await sonarrClient(this.factory);
    const queue = await client.getEpisodeQueue();
    const byEpisode = new Map<number, SonarrQueueItem[]>();
    for (const item of queue) {
      if (typeof item.episodeId !== 'number') continue;
      byEpisode.set(item.episodeId, [...(byEpisode.get(item.episodeId) ?? []), item]);
    }

    const now = this.clock();
    const toLookAt: Array<{ row: InFlightRow; episodeId: number }> = [];
    for (const row of rows) {
      result.checked++;
      const key = String(row.id);
      const episodeId = Number.parseInt(row.provider_item_id, 10);
      if (!Number.isFinite(episodeId)) continue;
      const items = byEpisode.get(episodeId);
      if (items?.length) {
        result.downloading++;
        try {
          await this.recordProgress(row, items, now);
        } catch (error) {
          logger.warn(`Couldn't record Sonarr progress for request ${row.id}: ${(error as Error).message}`);
        }
        continue;
      }
      // Not in the queue: look at the file when a download just left, and
      // now and then for episodes that are still waiting.
      if (row.status === 'wanted') {
        if (now - (this.lastFileCheck.get(key) ?? 0) < WANTED_FILE_CHECK_MS) continue;
        this.lastFileCheck.set(key, now);
      }
      toLookAt.push({ row, episodeId });
    }
    if (toLookAt.length === 0) return result;

    const episodes = new Map<number, SonarrEpisode>(
      (await client.getEpisodesByIds([...new Set(toLookAt.map(x => x.episodeId))])).map(e => [e.id, e]),
    );
    const importedShows = new Set<number>();
    for (const { row, episodeId } of toLookAt) {
      try {
        const episode = episodes.get(episodeId);
        if (episode?.hasFile) {
          if (await this.markImported(row)) {
            result.imported++;
            if (row.show_tmdb_id) importedShows.add(Number(row.show_tmdb_id));
          }
        } else if (row.status === 'acquiring') {
          await this.backToWanted(row, episode === undefined);
        }
      } catch (error) {
        logger.warn(`Couldn't follow request ${row.id} ("${row.title}") in Sonarr: ${(error as Error).message}`);
      }
    }
    for (const showTmdbId of importedShows) await this.checkPlex(showTmdbId);
    return result;
  }

  private async recordProgress(row: InFlightRow, items: SonarrQueueItem[], now: number): Promise<void> {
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
      logger.info(`Sonarr is downloading "${row.title}" (request ${row.id})`);
      this.broadcastStatus(row, 'acquiring');
    }

    const payload: SonarrProgressPayload = {
      requestId: key,
      title: row.title,
      transferId: null,
      provider: 'sonarr',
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
    if (last && last.progress === payload.progress && last.status === payload.status
        && last.eta === payload.eta && last.errorMessage === payload.errorMessage) {
      return;
    }
    sseManager.broadcast('transfer:progress', payload);
  }

  /** Sonarr has the episode's file: the request is acquired. False if another path got there first. */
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
             -- Never true here: only updateRequestToAvailable() says it is on Plex.
             plex_available = COALESCE(plex_available, false)
       WHERE id = $1 AND status IN ('wanted', 'acquiring')
    `, [row.id]);
    this.forget(String(row.id));
    if (update.rowCount === 0) return false;
    logger.info(`Sonarr imported "${row.title}" (request ${row.id})`);
    this.broadcastStatus(row, 'available');
    return true;
  }

  /**
   * Flip the show's requests whose episodes Plex already has. Works from the
   * synced Plex episodes, so it finds them once the Plex webhook or sync has
   * seen the import; otherwise the regular sweep does it later.
   */
  private async checkPlex(showTmdbId: number): Promise<void> {
    try {
      await reconcileEpisodeRequestsForShow(
        this.db,
        createAvailabilityCheckService(this.db),
        showTmdbId,
        MATCHABLE_STATUSES,
        'Sonarr import',
      );
    } catch (error) {
      logger.warn(`Plex check after Sonarr import failed for show ${showTmdbId}: ${(error as Error).message}`);
    }
  }

  /** The download left the queue with no file. Sonarr keeps looking. */
  private async backToWanted(row: InFlightRow, episodeGone: boolean): Promise<void> {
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
    logger.info(episodeGone
      ? `"${row.title}" (request ${row.id}) is no longer in Sonarr; marked waiting again`
      : `Sonarr's download of "${row.title}" (request ${row.id}) ended without a file; Sonarr will keep looking`);
    this.broadcastStatus(row, 'wanted');
  }

  private broadcastStatus(row: InFlightRow, status: 'wanted' | 'acquiring' | 'available'): void {
    sseManager.broadcast('request:changed', {
      changeType: 'update',
      requestId: String(row.id),
      contentType: 'episode',
      title: row.title,
      status,
      source: 'Sonarr',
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

export const sonarrQueueMonitor = new SonarrQueueMonitor();
