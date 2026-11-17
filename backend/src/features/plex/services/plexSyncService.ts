import { Pool } from 'pg';
import { nextTick } from '../../../shared/utils/nextTick';
import plexLibraryService from './plexLibraryService';
import settingsService from '../../admin/services/settingsService';
import configHelper from '../../../shared/utils/configHelper';
import { createServiceLogger } from '../../../utils/logger';
import { plexFetch } from './plexHttpClient';
import newsletterRecipientService from '../../admin/services/newsletterRecipientService';

const logger = createServiceLogger('PlexSync');

// Plex library interface
interface PlexLibraryItem {
  title: string;
  type: string;
  key: string;
  [key: string]: unknown;
}
import ApiResponseCacheService from '../../admin/services/apiResponseCacheService';
import tvShowCacheService from '../../tv-shows/services/tvShowCacheService';

/** What a full scan managed to enumerate for one media type.
 *
 * `complete` is false as soon as any library of that type couldn't be fully
 * read — it threw, or it came back empty. An empty section is indistinguishable
 * from a section Plex is mid-rebuild on (Plex answers 200 with no Metadata
 * either way), and with a second library still reporting normally the seen-set
 * stays non-empty, so size alone can't detect the hole. */
interface ScanCoverage {
  ratingKeys: Set<string>;
  complete: boolean;
}

const newScanCoverage = (): ScanCoverage => ({ ratingKeys: new Set<string>(), complete: true });

interface SyncPlexMovie {
  ratingKey: string;
  libraryKey: string;
  title: string;
  year?: number;
  duration?: number;
  addedAt?: number;
  updatedAt?: number;
  viewCount?: number;
  lastViewedAt?: number;
  summary?: string;
  tagline?: string;
  thumb?: string;
  art?: string;
  clearLogo?: string;
  backgroundSquare?: string;
  contentRating?: string;
  studio?: string;
  guid?: string; // Contains TMDB/IMDB IDs
  rating?: number;
}

interface SyncPlexTVShow {
  ratingKey: string;
  libraryKey: string;
  title: string;
  year?: number;
  addedAt?: number;
  updatedAt?: number;
  summary?: string;
  thumb?: string;
  art?: string;
  clearLogo?: string;
  backgroundSquare?: string;
  contentRating?: string;
  studio?: string;
  guid?: string;
  seasonCount?: number;
  childCount?: number; // episode count
  rating?: number;
}

// Type for Plex Image objects from API responses
type PlexImage = string | {
  type?: string;
  url?: string;
  key?: string;
  [key: string]: unknown;
};

// PlexEpisode interface - currently unused but kept for future episode sync features
// interface PlexEpisode {
//   ratingKey: string;
//   parentRatingKey: string; // season
//   grandparentRatingKey: string; // show
//   title?: string;
//   index?: number; // episode number
//   parentIndex?: number; // season number
//   duration?: number;
//   addedAt?: number;
//   updatedAt?: number;
//   viewCount?: number;
//   lastViewedAt?: number;
//   summary?: string;
//   thumb?: string;
// }

/** Plex's originallyAvailableAt ("YYYY-MM-DD"), or null when missing or malformed. */
export function plexAirDate(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** One library pass of a running sync: how many items it has worked through. */
export interface SyncProgress {
  phase: 'movies' | 'shows';
  done: number;
  total: number;
}

/** What the Home card needs to show the first library sync (PLX-355). */
export interface FirstSyncStatus {
  enabled: boolean;
  syncing: boolean;
  progress: SyncProgress | null;
  /** A clean full scan has finished at least once. */
  completed: boolean;
  lastRunAt: string | null;
  lastRunHadErrors: boolean;
  movies: number;
  shows: number;
}

interface SyncStats {
  moviesProcessed: number;
  moviesAdded: number;
  moviesUpdated: number;
  moviesSkipped: number;
  moviesDeactivated: number;
  tvShowsProcessed: number;
  tvShowsAdded: number;
  tvShowsUpdated: number;
  tvShowsSkipped: number;
  tvShowsDeactivated: number;
  episodesProcessed: number;
  episodesAdded: number;
  episodesUpdated: number;
  episodesDeactivated: number;
  duration: number;
  errors: string[];
}

export class PlexSyncService {
  private static instance: PlexSyncService;
  private intervalId: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;
  /** Interval the running timer was armed with, so a settings change can tell whether to re-arm. */
  private intervalMinutes: number | null = null;
  /** When the current timer was armed; next runs fall on whole intervals after it. */
  private timerArmedAt: number | null = null;
  /** When the last sync finished, in this process. */
  private lastRunAt: number | null = null;
  private isSyncing: boolean = false;
  /** Where the running sync is, for the Home first-sync card (PLX-355). Null when idle. */
  private progress: SyncProgress | null = null;
  /** Whether the last finished sync reported errors. */
  private lastRunHadErrors = false;
  private plexUrl: string | null = null;
  private plexToken: string | null = null;
  /** In-process fallback for the last completed full scan, used when the
   * settings row can't be read or written (see persistSyncTimestamp). Without
   * it, a settings-layer failure makes shouldPerformFullScan return true on
   * every tick and each hourly sync becomes a multi-minute full library scan. */
  private lastFullScanAt: number | null = null;
  private apiCacheService: ApiResponseCacheService;
  
  private constructor(private pool: Pool) {
    this.apiCacheService = new ApiResponseCacheService(pool);
  }

  public static getInstance(pool: Pool): PlexSyncService {
    if (!PlexSyncService.instance) {
      PlexSyncService.instance = new PlexSyncService(pool);
    }
    return PlexSyncService.instance;
  }

  /**
   * Start the Plex sync service if enabled in settings
   */
  public async start(): Promise<void> {
    try {
      const isEnabled = await this.isSyncEnabled();
      if (!isEnabled) {
        logger.info('🔄 Plex Sync Service is disabled in settings');
        return;
      }

      if (this.isRunning) {
        logger.info('🔄 Plex Sync Service is already running');
        return;
      }

      const intervalMinutes = await this.getSyncInterval();
      await this.startWithSettings(true, intervalMinutes);
    } catch (error) {
      logger.error('❌ Failed to start Plex Sync Service:', error);
    }
  }

  /**
   * Start the service with explicit settings
   */
  public async startWithSettings(enabled: boolean, intervalMinutes: number): Promise<void> {
    try {
      if (!enabled) {
        logger.info('🔄 Plex Sync Service is disabled (explicit setting)');
        return;
      }

      if (this.isRunning) {
        logger.info('🔄 Plex Sync Service is already running');
        return;
      }

      const intervalMs = intervalMinutes * 60 * 1000;
      logger.info(`🔄 Starting Plex Sync Service - syncing every ${intervalMinutes} minutes`);
      
      // Run initial sync after a short delay
      setTimeout(() => {
        this.performSync('startup');
      }, 5000);
      
      // Then run on interval  
      this.intervalId = setInterval(() => {
        this.performSync('scheduled');
      }, intervalMs);
      
      this.isRunning = true;
      this.intervalMinutes = intervalMinutes;
      this.timerArmedAt = Date.now();
    } catch (error) {
      logger.error('❌ Failed to start Plex Sync Service:', error);
    }
  }

  /**
   * Make the running timer match the given settings: start it, stop it, or
   * re-arm it on a new interval. Starting runs a first sync a few seconds
   * later; re-arming a running service on a new interval does not.
   */
  public async applySettings(enabled: boolean, intervalMinutes: number): Promise<void> {
    if (!enabled) {
      this.stop();
      return;
    }
    if (this.isRunning && this.intervalMinutes === intervalMinutes) return;
    if (this.isRunning && this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = setInterval(() => {
        this.performSync('scheduled');
      }, intervalMinutes * 60 * 1000);
      this.intervalMinutes = intervalMinutes;
      this.timerArmedAt = Date.now();
      logger.info(`🔄 Plex Sync Service now syncing every ${intervalMinutes} minutes`);
      return;
    }
    await this.startWithSettings(true, intervalMinutes);
  }

  /** Re-read the stored settings and apply them. Called after Settings saves a sync key. */
  public async applyStoredSettings(): Promise<void> {
    try {
      const [enabled, minutes] = await Promise.all([this.isSyncEnabled(), this.getSyncInterval()]);
      await this.applySettings(enabled, minutes);
    } catch (error) {
      logger.error('❌ Failed to apply Plex sync settings:', error);
    }
  }

  /**
   * Stop the sync service
   */
  public stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.isRunning = false;
      this.intervalMinutes = null;
      this.timerArmedAt = null;
      logger.info('🔄 Plex Sync Service stopped');
    }
  }

  /**
   * Restart the service (useful when settings change)
   */
  public async restart(): Promise<void> {
    this.stop();
    await this.start();
  }

  /**
   * Get service status
   */
  public getStatus(): {
    isRunning: boolean;
    isSyncing: boolean;
    intervalMinutes: number | null;
    lastRunAt: string | null;
    nextRunAt: string | null;
  } {
    return {
      isRunning: this.isRunning,
      isSyncing: this.isSyncing,
      intervalMinutes: this.intervalMinutes,
      lastRunAt: this.lastRunAt ? new Date(this.lastRunAt).toISOString() : null,
      nextRunAt: nextTick(this.timerArmedAt, this.intervalMinutes),
    };
  }

  /**
   * The first library sync, for the Home card (PLX-355): is it running, how
   * far it has got, and whether a clean full scan has ever finished.
   */
  public async getFirstSyncStatus(): Promise<FirstSyncStatus> {
    const [enabled, lastFull, counts] = await Promise.all([
      this.isSyncEnabled(),
      settingsService.getSetting('plex_sync_last_full_run').catch(() => null),
      this.pool.query(
        `SELECT (SELECT COUNT(*) FROM plex_movies WHERE is_active = true) AS movies,
                (SELECT COUNT(*) FROM plex_tv_shows WHERE is_active = true) AS shows`
      ),
    ]);
    const row = counts.rows[0] ?? {};
    return {
      enabled,
      syncing: this.isSyncing,
      progress: this.progress ? { ...this.progress } : null,
      completed: !!lastFull?.value,
      lastRunAt: this.lastRunAt ? new Date(this.lastRunAt).toISOString() : null,
      lastRunHadErrors: this.lastRunHadErrors,
      movies: Number(row.movies ?? 0),
      shows: Number(row.shows ?? 0),
    };
  }

  /**
   * Manually trigger a sync
   * @param forceFull - If true, forces a full scan regardless of last sync time
   */
  public async triggerManualSync(forceFull: boolean = false): Promise<SyncStats> {
    logger.info(`🔄 Manual Plex sync triggered${forceFull ? ' (FORCED FULL SCAN)' : ''}`);
    
    if (forceFull) {
      // Temporarily override shouldPerformFullScan by passing a flag
      // We'll modify performSync to accept a forceFull parameter
      return await this.performSync('manual', true);
    }
    
    return await this.performSync('manual');
  }

  /**
   * Sync a single item by ratingKey (Phase 3: Webhook support)
   * Used for real-time updates when Plex sends webhook events
   *
   * @param force when true, bypasses the movieNeedsUpdate / tvShowNeedsUpdate
   *   change-detection check and unconditionally writes the freshly-fetched
   *   metadata. Used by the admin artwork-edit flow where the row may have
   *   stale image fields the heuristic won't otherwise refresh.
   */
  public async syncSingleItem(ratingKey: string, type: 'movie' | 'show', force = false): Promise<void> {
    logger.info(`🎯 Webhook: Syncing single ${type} with ratingKey: ${ratingKey}${force ? ' (forced)' : ''}`);

    try {
      if (type === 'movie') {
        await this.syncSingleMovie(ratingKey, force);
      } else if (type === 'show') {
        await this.syncSingleTVShow(ratingKey, force);
      }
      logger.info(`✅ Webhook: Successfully synced ${type} ${ratingKey}`);

      // Invalidate all enriched caches so next API request returns fresh Plex availability
      await this.invalidateRelatedCaches({ type, ratingKey, reason: 'library-new' });
    } catch (error) {
      logger.error(`❌ Webhook: Failed to sync ${type} ${ratingKey}:`, error);
      throw error;
    }
  }

  /**
   * Update watch status for a single item (Phase 3: Webhook support)
   * Called when Plex sends media.scrobble event
   */
  public async updateWatchStatus(ratingKey: string, viewCount: number): Promise<void> {
    logger.info(`👁️ Webhook: Updating watch status for ${ratingKey} (viewCount: ${viewCount})`);

    try {
      // Try movie first
      const movieResult = await this.pool.query(
        `UPDATE plex_movies
         SET view_count = $1, last_viewed_at = NOW(), synced_at = NOW()
         WHERE plex_rating_key = $2 AND is_active = true
         RETURNING id`,
        [viewCount, ratingKey]
      );

      if (movieResult.rowCount && movieResult.rowCount > 0) {
        logger.info(`✅ Webhook: Updated movie ${ratingKey} watch status`);
        await this.invalidateRelatedCaches({ reason: 'watch-status' });
        return;
      }

      // Try TV episode
      const episodeResult = await this.pool.query(
        `UPDATE plex_tv_episodes
         SET view_count = $1, last_viewed_at = NOW(), synced_at = NOW()
         WHERE plex_rating_key = $2 AND is_active = true
         RETURNING id`,
        [viewCount, ratingKey]
      );

      if (episodeResult.rowCount && episodeResult.rowCount > 0) {
        logger.info(`✅ Webhook: Updated episode ${ratingKey} watch status`);
        await this.invalidateRelatedCaches({ reason: 'watch-status' });
        return;
      }

      logger.warn(`⚠️ Webhook: No content found with ratingKey ${ratingKey}`);
    } catch (error) {
      logger.error(`❌ Webhook: Failed to update watch status for ${ratingKey}:`, error);
      throw error;
    }
  }

  /**
   * Sync a single movie by ratingKey
   */
  private async syncSingleMovie(ratingKey: string, force = false): Promise<void> {
    try {
      // Get movie details from Plex
       
      const detailUrl = `${this.plexUrl}/library/metadata/${ratingKey}?X-Plex-Token=${this.plexToken}`;
      const response = await plexFetch(detailUrl, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(30000)
      });

      if (!response.ok) {
        throw new Error(`Plex API returned ${response.status}`);
      }

       
      const data = await response.json() as any;
      const metadata = data?.MediaContainer?.Metadata?.[0];

      if (!metadata) {
        throw new Error('No metadata found in Plex response');
      }

      // Convert to sync format
      const movie: SyncPlexMovie = {
        ratingKey: metadata.ratingKey,
        libraryKey: metadata.librarySectionID,
        title: metadata.title,
        year: metadata.year,
        duration: metadata.duration,
        addedAt: metadata.addedAt,
        updatedAt: metadata.updatedAt,
        viewCount: metadata.viewCount,
        lastViewedAt: metadata.lastViewedAt,
        summary: metadata.summary,
        tagline: metadata.tagline,
        thumb: metadata.thumb,
        art: metadata.art,
        clearLogo: metadata.clearlogo || metadata.clearLogo,
        backgroundSquare: metadata.backgroundSquare,
        contentRating: metadata.contentRating,
        studio: metadata.studio,
        guid: metadata.guid
      };

      // Sync using existing logic
      const stats = this.getEmptyStats();
      await this.syncMovie(movie, metadata.librarySectionID, stats, force);

      logger.info(`📊 Single movie sync: ${stats.moviesAdded ? 'added' : stats.moviesUpdated ? 'updated' : 'skipped'}`);
    } catch (error) {
      logger.error(`Failed to sync single movie ${ratingKey}:`, error);
      throw error;
    }
  }

  /**
   * Sync a single TV show by ratingKey
   */
  private async syncSingleTVShow(ratingKey: string, force = false): Promise<void> {
    try {
      // Get show details from Plex
       
      const detailUrl = `${this.plexUrl}/library/metadata/${ratingKey}?X-Plex-Token=${this.plexToken}`;
      const response = await plexFetch(detailUrl, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(30000)
      });

      if (!response.ok) {
        throw new Error(`Plex API returned ${response.status}`);
      }

       
      const data = await response.json() as any;
      const metadata = data?.MediaContainer?.Metadata?.[0];

      if (!metadata) {
        throw new Error('No metadata found in Plex response');
      }

      // Convert to sync format
      const show: SyncPlexTVShow = {
        ratingKey: metadata.ratingKey,
        libraryKey: metadata.librarySectionID,
        title: metadata.title,
        year: metadata.year,
        addedAt: metadata.addedAt,
        updatedAt: metadata.updatedAt,
        summary: metadata.summary,
        thumb: metadata.thumb,
        art: metadata.art,
        clearLogo: metadata.clearlogo || metadata.clearLogo,
        backgroundSquare: metadata.backgroundSquare,
        contentRating: metadata.contentRating,
        studio: metadata.studio,
        seasonCount: metadata.childCount,
        childCount: metadata.leafCount,
        guid: metadata.guid
      };

      // Sync using existing logic
      const stats = this.getEmptyStats();
      await this.syncTVShow(show, metadata.librarySectionID, stats, force);

      logger.info(`📊 Single TV show sync: ${stats.tvShowsAdded ? 'added' : stats.tvShowsUpdated ? 'updated' : 'skipped'}`);
    } catch (error) {
      logger.error(`Failed to sync single TV show ${ratingKey}:`, error);
      throw error;
    }
  }

  /**
   * Perform a full Plex library sync
   * @param context - Context string for logging
   * @param forceFull - If true, forces a full scan regardless of last sync time
   */
  private async performSync(context: string, forceFull: boolean = false): Promise<SyncStats> {
    if (this.isSyncing) {
      logger.info('🔄 Plex sync already in progress, skipping');
      return this.getEmptyStats();
    }

    const startTime = Date.now();
    this.isSyncing = true;
    
    const stats: SyncStats = {
      moviesProcessed: 0,
      moviesAdded: 0,
      moviesUpdated: 0,
      moviesSkipped: 0,
      moviesDeactivated: 0,
      tvShowsProcessed: 0,
      tvShowsAdded: 0,
      tvShowsUpdated: 0,
      tvShowsSkipped: 0,
      tvShowsDeactivated: 0,
      episodesProcessed: 0,
      episodesAdded: 0,
      episodesUpdated: 0,
      episodesDeactivated: 0,
      duration: 0,
      errors: []
    };

    try {
      logger.info(`🔄 ${context}: Starting Plex library sync...`);

      // Check if Plex is properly configured before attempting sync
      const plexUrl = await configHelper.getPlexServerUrl();
      const plexToken = await configHelper.getPlexToken();

      if (!plexUrl || !plexToken) {
        logger.info('⚠️  Plex not configured (missing URL or token), skipping sync');
        return stats;
      }

      // Store for use by sync methods
      this.plexUrl = plexUrl;
      this.plexToken = plexToken;

      logger.info(`🔄 ${context}: Plex configured at ${plexUrl}`);

      // Check if this should be a full scan or incremental
      const shouldFullScan = forceFull || await this.shouldPerformFullScan();
      const syncType = shouldFullScan ? 'full' : 'incremental';

      logger.info(`🔄 ${context}: Performing ${syncType} sync${forceFull ? ' (FORCED)' : ''}`);

      // Get all Plex libraries
      logger.info(`🔍 DEBUG: Getting Plex libraries...`);
      const libraries = await plexLibraryService.getLibraries();
      logger.info(`🔍 DEBUG: Retrieved ${libraries?.length || 0} libraries from Plex`);
      
      if (!libraries || libraries.length === 0) {
        logger.info('⚠️  No Plex libraries found');
        return stats;
      }

      // Log library details
      libraries.forEach((lib, idx: number) => {
        logger.info(`🔍 DEBUG: Library ${idx + 1}: "${lib.title}" (type: ${lib.type}, key: ${lib.key})`);
      });

      // What this scan actually managed to enumerate. Deactivation reads from
      // here — see markInactiveContent for why a timestamp can't serve.
      const movieCoverage = newScanCoverage();
      const showCoverage = newScanCoverage();

      // Sync each library
      for (const library of libraries) {
        try {
          if (library.type === 'movie') {
            await this.syncMovieLibrary(library as unknown as PlexLibraryItem, stats, shouldFullScan, movieCoverage);
          } else if (library.type === 'show') {
            await this.syncTVLibrary(library as unknown as PlexLibraryItem, stats, shouldFullScan, showCoverage);
          }
        } catch (error) {
          const errorMsg = `Failed to sync library ${library.title}: ${error}`;
          logger.error(`❌ ${context}: ${errorMsg}`);
          stats.errors.push(errorMsg);
          // A library we couldn't read leaves a hole in the seen-set, so nothing
          // of this type may be deactivated against it.
          if (library.type === 'movie') movieCoverage.complete = false;
          else if (library.type === 'show') showCoverage.complete = false;
        }
      }

      // Mark inactive content (content that was removed from Plex)
      if (shouldFullScan) {
        await this.markInactiveContent(stats, movieCoverage, showCoverage);
      }

      // Update last run timestamps. The full-scan timestamp is tracked
      // separately because shouldPerformFullScan() measures against it: when
      // both shared one key, every hourly incremental sync reset the clock and
      // the 24h full scan could never come due.
      const completedAt = new Date().toISOString();
      await this.persistSyncTimestamp('plex_sync_last_run', completedAt);
      // Only a clean full scan counts as one. Stamping it after a scan that
      // errored (and therefore skipped deactivation) would defer the next full
      // scan a further 24h, so a persistently failing library would mean
      // removals are never detected.
      if (shouldFullScan && stats.errors.length === 0) {
        this.lastFullScanAt = Date.now();
        await this.persistSyncTimestamp('plex_sync_last_full_run', completedAt);
      }
      
      // Invalidate related caches
      await this.invalidateRelatedCaches();

      // Sync newsletter recipients (Plex users) for newsletter feature
      try {
        const newsletterEnabled = (await settingsService.getSetting('newsletter_enabled'))?.value;
        if (newsletterEnabled === 'true') {
          logger.info('📧 Syncing newsletter recipients from Plex users...');
          const syncResult = await newsletterRecipientService.syncPlexRecipients();
          logger.info(`📧 Newsletter recipients synced: ${syncResult.added} added, ${syncResult.updated} updated`);
        }
      } catch (error) {
        logger.warn('⚠️  Failed to sync newsletter recipients (non-fatal):', error);
        // Don't add to errors - this is a non-critical operation
      }

      stats.duration = Date.now() - startTime;
      logger.info(`✅ ${context}: Plex sync completed in ${stats.duration}ms`);
      logger.info(`📊 ${context}: Movies: ${stats.moviesAdded} added, ${stats.moviesUpdated} updated, ${stats.moviesSkipped} skipped, ${stats.moviesDeactivated} deactivated`);
      logger.info(`📊 ${context}: TV Shows: ${stats.tvShowsAdded} added, ${stats.tvShowsUpdated} updated, ${stats.tvShowsSkipped} skipped, ${stats.tvShowsDeactivated} deactivated`);
      logger.info(`📊 ${context}: Episodes: ${stats.episodesAdded} added, ${stats.episodesUpdated} updated, ${stats.episodesDeactivated} deactivated`);
      
      // Summary of image assets populated
      try {
        const imageStats = await this.pool.query(`
          SELECT 
            COUNT(*) FILTER (WHERE clearlogo_url IS NOT NULL) as movies_with_clearlogo,
            COUNT(*) FILTER (WHERE background_square_url IS NOT NULL) as movies_with_background_square,
            COUNT(*) as total_movies
          FROM plex_movies
          WHERE is_active = true
        `);
        if (imageStats.rows.length > 0) {
          const stats = imageStats.rows[0];
          logger.info(`🖼️  Image assets summary: ${stats.movies_with_background_square}/${stats.total_movies} movies have backgroundSquare, ${stats.movies_with_clearlogo}/${stats.total_movies} movies have clearLogo`);
        }
      } catch (error) {
        logger.warn('Failed to get image asset summary:', error);
      }

    } catch (error) {
      // Handle specific connection errors more gracefully
      if (error instanceof Error) {
        if (error.message.includes('ECONNREFUSED') || error.message.includes('fetch failed')) {
          logger.info(`⚠️  ${context}: Plex server not reachable, will retry on next sync`);
          stats.errors.push('Plex server not reachable');
        } else {
          const errorMsg = `Plex sync failed: ${error.message}`;
          logger.error(`❌ ${context}: ${errorMsg}`);
          stats.errors.push(errorMsg);
        }
      } else {
        const errorMsg = `Plex sync failed: ${error}`;
        logger.error(`❌ ${context}: ${errorMsg}`);
        stats.errors.push(errorMsg);
      }
      stats.duration = Date.now() - startTime;
    } finally {
      this.isSyncing = false;
      this.progress = null;
      this.lastRunHadErrors = stats.errors.length > 0;
      this.lastRunAt = Date.now();
    }

    return stats;
  }

  /**
   * Sync a movie library
   */
  private async syncMovieLibrary(library: PlexLibraryItem, stats: SyncStats, fullScan: boolean, coverage?: ScanCoverage): Promise<void> {
    logger.info(`🎬 Syncing movie library: ${library.title}`);

    let movies = await plexLibraryService.getMoviesFromLibrary(library.key, false); // Get all movies
    if (!movies || movies.length === 0) {
      logger.info(`⚠️  No movies found in library ${library.title}`);
      // Can't tell an empty section from one Plex is rebuilding, so this scan
      // is no longer authoritative about what's missing.
      if (coverage) coverage.complete = false;
      return;
    }

    // Record every movie Plex returned, before incremental filtering narrows the
    // list — a movie skipped as unchanged is still present on the server, and
    // deactivation keys off this set.
    for (const movie of movies) {
      if (movie.ratingKey) coverage?.ratingKeys.add(String(movie.ratingKey));
    }

    // Apply intelligent filtering for incremental syncs
    if (!fullScan) {
      const originalCount = movies.length;
      const syncMovies = this.convertToSyncMovies(movies);
      const filteredSyncMovies = await this.filterRecentlyChangedMovies(syncMovies);
      movies = this.convertFromSyncMovies(filteredSyncMovies);
      logger.info(`🔄 Incremental sync: Filtered to ${movies.length} recently changed movies (from ${originalCount} total)`);
    }

    if (movies.length === 0) {
      logger.info(`✅ No movies need updating in library ${library.title}`);
      return;
    }

    logger.info(`📊 Found ${movies.length} movies to process in library ${library.title}`);
    stats.moviesProcessed += movies.length;
    this.progress = { phase: 'movies', done: 0, total: movies.length };

    // Process movies in smaller batches to avoid overwhelming Plex API
    const batchSize = 5; // Further reduced to 5 for large datasets
    const totalBatches = Math.ceil(movies.length / batchSize);
    
    for (let i = 0; i < movies.length; i += batchSize) {
      const batch = movies.slice(i, i + batchSize);
      const batchNumber = Math.floor(i/batchSize) + 1;
      const progressPercent = Math.round((batchNumber / totalBatches) * 100);
      
      logger.info(`🔄 Processing movie batch ${batchNumber}/${totalBatches} (${progressPercent}%) - ${batch.length} movies`);
      
      // Process each movie in the batch with individual error handling
      await Promise.all(batch.map(async (movie) => {
        try {
          const syncMovie = this.convertToSyncMovie(movie, library.key);
          await this.syncMovie(syncMovie, library.key, stats);
        } catch (error) {
          logger.error(`❌ Failed to sync movie "${movie.title}" (${movie.ratingKey}):`, error);
          stats.errors.push(`Movie sync failed: ${movie.title} - ${error}`);
        }
      }));
      
      if (this.progress) this.progress.done = Math.min(movies.length, i + batch.length);

      // Add delay between batches to prevent API overwhelming (matches TV show delay)
      if (i + batchSize < movies.length) {
        await new Promise(resolve => setTimeout(resolve, 500)); // 0.5 second delay to match TV shows
      }
      
      // Log progress every 10 batches or for final batch
      if (batchNumber % 10 === 0 || batchNumber === totalBatches) {
        logger.info(`📈 Movie sync progress: ${i + batchSize} / ${movies.length} movies processed (${progressPercent}%)`);
      }
    }
  }

  /**
   * Sync a TV show library
   */
  private async syncTVLibrary(library: PlexLibraryItem, stats: SyncStats, fullScan: boolean, coverage?: ScanCoverage): Promise<void> {
    logger.info(`📺 Syncing TV library: ${library.title}`);

    let shows = await plexLibraryService.getTVShowsFromLibrary(library.key, false); // Get all shows
    if (!shows || shows.length === 0) {
      logger.info(`⚠️  No TV shows found in library ${library.title}`);
      if (coverage) coverage.complete = false; // See syncMovieLibrary.
      return;
    }

    // See syncMovieLibrary: record before incremental filtering.
    for (const show of shows) {
      if (show.ratingKey) coverage?.ratingKeys.add(String(show.ratingKey));
    }

    // Apply intelligent filtering for incremental syncs
    if (!fullScan) {
      const originalCount = shows.length;
      const syncShows = this.convertToSyncTVShows(shows);
      const filteredSyncShows = await this.filterRecentlyChangedTVShows(syncShows);
      shows = this.convertFromSyncTVShows(filteredSyncShows);
      logger.info(`🔄 Incremental sync: Filtered to ${shows.length} recently changed TV shows (from ${originalCount} total)`);
    }

    if (shows.length === 0) {
      logger.info(`✅ No TV shows need updating in library ${library.title}`);
      return;
    }

    logger.info(`🔍 DEBUG: Found ${shows.length} TV shows to process in library ${library.title}`);
    // Log first few shows to see their structure
    shows.slice(0, 3).forEach((show: { title?: string; year?: number; guid?: string; ratingKey?: string }, idx: number) => {
      logger.info(`🔍 DEBUG: Show ${idx + 1}: title="${show.title}", guid="${show.guid}", ratingKey="${show.ratingKey}"`);
    });

    stats.tvShowsProcessed += shows.length;
    this.progress = { phase: 'shows', done: 0, total: shows.length };

    // Process shows in smaller batches to avoid overwhelming Plex API
    const batchSize = 5; // Smaller batches for TV shows since they require more detailed calls
    for (let i = 0; i < shows.length; i += batchSize) {
      const batch = shows.slice(i, i + batchSize);
      logger.info(`🔄 Processing TV batch ${Math.floor(i/batchSize) + 1}/${Math.ceil(shows.length/batchSize)} (${batch.length} shows)`);
      
      await Promise.all(batch.map(show => {
        const syncShow = this.convertToSyncTVShow(show, library.key);
        return this.syncTVShow(syncShow, library.key, stats);
      }));
      if (this.progress) this.progress.done = Math.min(shows.length, i + batch.length);
      
      // Add a small delay between batches to avoid overwhelming the API
      if (i + batchSize < shows.length) {
        await new Promise(resolve => setTimeout(resolve, 500)); // 0.5 second delay
      }
    }
  }

  /**
   * Check if a movie needs to be updated in the database
   * Phase 2 optimization: Skip database writes for unchanged content
   */
  private async movieNeedsUpdate(movie: SyncPlexMovie): Promise<{ needsUpdate: boolean; isNew: boolean }> {
    try {
      const result = await this.pool.query(
        `SELECT updated_at, view_count, title, year, tmdb_id, imdb_id, background_square_url, clearlogo_url
         FROM plex_movies
         WHERE plex_rating_key = $1 AND is_active = true`,
        [movie.ratingKey]
      );

      // New content always needs to be added
      if (result.rows.length === 0) {
        return { needsUpdate: true, isNew: true };
      }

      const dbMovie = result.rows[0];

      // Check if any key fields have changed
      const plexUpdatedAt = movie.updatedAt ? new Date(movie.updatedAt * 1000) : null;
      const dbUpdatedAt = dbMovie.updated_at ? new Date(dbMovie.updated_at) : null;

      // Check if Plex metadata has been updated
      const plexMetadataUpdated = plexUpdatedAt && dbUpdatedAt && plexUpdatedAt > dbUpdatedAt;

      // Always update if:
      // 1. Plex timestamp is newer than DB timestamp (this will also fetch images if they're available)
      if (plexMetadataUpdated) {
        return { needsUpdate: true, isNew: false };
      }

      // 2. View count has changed
      if ((movie.viewCount || 0) !== (dbMovie.view_count || 0)) {
        return { needsUpdate: true, isNew: false };
      }

      // 3. Core metadata has changed
      if (movie.title !== dbMovie.title ||
          movie.year !== dbMovie.year) {
        return { needsUpdate: true, isNew: false };
      }

      // Note: We no longer check for missing images here to prevent infinite re-syncs.
      // Images will be populated when Plex metadata is updated (check #1 above).
      // This preserves the Phase 2 optimization that skips database writes for unchanged content.

      // Content is unchanged, skip database write
      return { needsUpdate: false, isNew: false };
    } catch (error) {
      logger.warn(`Error checking if movie ${movie.ratingKey} needs update:`, error);
      // On error, be safe and update
      return { needsUpdate: true, isNew: false };
    }
  }

  /**
   * Check if a TV show needs to be updated in the database
   * Phase 2 optimization: Skip database writes for unchanged content
   */
  private async tvShowNeedsUpdate(show: SyncPlexTVShow): Promise<{ needsUpdate: boolean; isNew: boolean }> {
    try {
      const result = await this.pool.query(
        `SELECT updated_at, title, year, season_count, episode_count, tmdb_id, imdb_id, background_square_url, clearlogo_url
         FROM plex_tv_shows
         WHERE plex_rating_key = $1 AND is_active = true`,
        [show.ratingKey]
      );

      // New content always needs to be added
      if (result.rows.length === 0) {
        return { needsUpdate: true, isNew: true };
      }

      const dbShow = result.rows[0];

      // Check if any key fields have changed
      const plexUpdatedAt = show.updatedAt ? new Date(show.updatedAt * 1000) : null;
      const dbUpdatedAt = dbShow.updated_at ? new Date(dbShow.updated_at) : null;

      // Check if Plex metadata has been updated
      const plexMetadataUpdated = plexUpdatedAt && dbUpdatedAt && plexUpdatedAt > dbUpdatedAt;

      // Always update if:
      // 1. Plex timestamp is newer than DB timestamp (this will also fetch images if they're available)
      if (plexMetadataUpdated) {
        return { needsUpdate: true, isNew: false };
      }

      // 2. Season/episode count has changed
      if ((show.seasonCount || 0) !== (dbShow.season_count || 0) ||
          (show.childCount || 0) !== (dbShow.episode_count || 0)) {
        return { needsUpdate: true, isNew: false };
      }

      // 3. Core metadata has changed
      if (show.title !== dbShow.title || show.year !== dbShow.year) {
        return { needsUpdate: true, isNew: false };
      }

      // Note: We no longer check for missing images here to prevent infinite re-syncs.
      // Images will be populated when Plex metadata is updated (check #1 above).
      // This preserves the Phase 2 optimization that skips database writes for unchanged content.

      // Content is unchanged, skip database write
      return { needsUpdate: false, isNew: false };
    } catch (error) {
      logger.warn(`Error checking if TV show ${show.ratingKey} needs update:`, error);
      // On error, be safe and update
      return { needsUpdate: true, isNew: false };
    }
  }

  /**
   * Sync individual movie to database
   */
  private async syncMovie(movie: SyncPlexMovie, libraryKey: string, stats: SyncStats, force = false): Promise<void> {
    try {
      // Phase 2: Check if movie needs updating
      const { needsUpdate, isNew } = await this.movieNeedsUpdate(movie);

      if (!needsUpdate && !force) {
        stats.moviesSkipped++;
        return; // Skip unchanged content
      }

      // Get detailed metadata for this movie to access Guid field with TMDB/IMDB IDs
      let tmdbId: number | undefined;
      let imdbId: string | undefined;
      let detailedGuid: string | undefined;
      let clearLogo: string | undefined;
      let backgroundSquare: string | undefined;
      
      try {
        // Request XML format first to get Image elements (they're not always in JSON)
         
        const detailUrl = `${this.plexUrl}/library/metadata/${movie.ratingKey}?X-Plex-Token=${this.plexToken}`;
        
        // Try XML first to get Image elements
        const xmlResponse = await plexFetch(detailUrl, {
          headers: { 'Accept': 'application/xml' },
          signal: AbortSignal.timeout(45000)
        });
        
        let xmlText: string | null = null;
        if (xmlResponse.ok) {
          xmlText = await xmlResponse.text();
        }
        
        // Also get JSON for other metadata
        const jsonResponse = await plexFetch(detailUrl, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(45000)
        });
        
        if (jsonResponse.ok) {
           
          const detailData = await jsonResponse.json() as any;
          const detailedMetadata = detailData?.MediaContainer?.Metadata?.[0];
          
          if (detailedMetadata?.Guid) {
            // Extract IDs from the detailed Guid array (capital G)
            const guidExtractionResult = this.extractIdsFromDetailedGuid(detailedMetadata.Guid);
            tmdbId = guidExtractionResult.tmdbId;
            imdbId = guidExtractionResult.imdbId;
            
            // Store the first guid as a string for the database
            detailedGuid = detailedMetadata.Guid[0]?.id;
          }

          // Extract clearLogo and backgroundSquare from Image elements
          // Plex API returns these as Image elements with type="clearLogo" and type="backgroundSquare"
          // In XML: <Image type="clearLogo" url="..."/> and <Image type="backgroundSquare" url="..."/>
          // In JSON, these might be at Metadata[0].Image, MediaContainer.Image, or as direct properties
          
          // First try to extract from XML (most reliable)
          if (xmlText) {
            try {
              // Parse XML to find Image elements
              // Match Image tags with type="clearLogo" and extract url attribute (attributes can be in any order)
              const clearLogoMatch = xmlText.match(/<Image[^>]*type=["']clearLogo["'][^>]*url=["']([^"']+)["']/i) ||
                                     xmlText.match(/<Image[^>]*url=["']([^"']+)["'][^>]*type=["']clearLogo["']/i);
              // Match Image tags with type="backgroundSquare" and extract url attribute
              const backgroundSquareMatch = xmlText.match(/<Image[^>]*type=["']backgroundSquare["'][^>]*url=["']([^"']+)["']/i) ||
                                            xmlText.match(/<Image[^>]*url=["']([^"']+)["'][^>]*type=["']backgroundSquare["']/i);
              
              if (clearLogoMatch && clearLogoMatch[1]) {
                clearLogo = clearLogoMatch[1].trim();
              }
              if (backgroundSquareMatch && backgroundSquareMatch[1]) {
                backgroundSquare = backgroundSquareMatch[1].trim();
              }
              
            } catch (xmlError) {
              logger.warn(`Failed to parse XML for movie ${movie.title}:`, xmlError);
            }
          }
          
          // Fallback to JSON extraction if XML didn't work
          if (detailedMetadata && (!clearLogo || !backgroundSquare)) {
            // Check multiple possible locations for Image array
            let images: PlexImage[] = [];
            
            // Try at metadata level first (most common location)
            if (detailedMetadata.Image) {
              images = Array.isArray(detailedMetadata.Image) ? detailedMetadata.Image : [detailedMetadata.Image];
            } else if (detailedMetadata.image) {
              images = Array.isArray(detailedMetadata.image) ? detailedMetadata.image : [detailedMetadata.image];
            }
            
            // If not found, try at MediaContainer level
            if (images.length === 0 && detailData?.MediaContainer?.Image) {
              images = Array.isArray(detailData.MediaContainer.Image) 
                ? detailData.MediaContainer.Image 
                : [detailData.MediaContainer.Image];
            }
            
            // Also check if images are nested in MediaContainer but not at top level
            if (images.length === 0 && detailData?.MediaContainer?.Metadata) {
              const allMetadata = Array.isArray(detailData.MediaContainer.Metadata) 
                ? detailData.MediaContainer.Metadata 
                : [detailData.MediaContainer.Metadata];
              for (const meta of allMetadata) {
                if (meta?.Image) {
                  const metaImages = Array.isArray(meta.Image) ? meta.Image : [meta.Image];
                  images.push(...metaImages);
                }
              }
            }
            
            // Find clearLogo image (only if not already extracted from XML)
            if (!clearLogo) {
              const clearLogoImage = images.find((img: PlexImage) => {
                if (typeof img === 'string') {
                  return img.includes('clearLogo');
                }
                return img.type === 'clearLogo' || img.type === 'clearlogo';
              });
              if (clearLogoImage) {
                const extractedUrl = typeof clearLogoImage === 'string' ? clearLogoImage : (clearLogoImage.url || clearLogoImage.key);
                clearLogo = extractedUrl ? extractedUrl.trim() : movie.clearLogo;
              } else {
                clearLogo = movie.clearLogo;
              }
            }
            
            // Find backgroundSquare image (only if not already extracted from XML)
            // Plex uses type="backgroundSquare" but the URL path is "squareArt"
            if (!backgroundSquare) {
              const backgroundSquareImage = images.find((img: PlexImage) => {
                if (typeof img === 'string') {
                  return img.includes('squareArt') || img.includes('backgroundSquare');
                }
                return img.type === 'backgroundSquare' || 
                       img.type === 'squareArt' || 
                       img.type === 'backgroundsquare' || 
                       img.type === 'squareart';
              });
              if (backgroundSquareImage) {
                const extractedUrl = typeof backgroundSquareImage === 'string' 
                  ? backgroundSquareImage 
                  : (backgroundSquareImage.url || backgroundSquareImage.key);
                backgroundSquare = extractedUrl ? extractedUrl.trim() : movie.backgroundSquare;
              } else {
                backgroundSquare = movie.backgroundSquare;
              }
            }
            
          }
        }
      } catch (error) {
        logger.warn(`Failed to get detailed metadata for movie ${movie.title} (${movie.ratingKey}):`, error);
        // Fall back to original movie data
        const fallbackResult = this.extractIdsFromGuid(movie.guid);
        tmdbId = fallbackResult.tmdbId;
        imdbId = fallbackResult.imdbId;
        detailedGuid = movie.guid;
        clearLogo = movie.clearLogo;
        backgroundSquare = movie.backgroundSquare;
      }
      
      const query = `
        INSERT INTO plex_movies (
          plex_rating_key, plex_library_key, title, year, tmdb_id, imdb_id,
          duration, added_at, updated_at, view_count, last_viewed_at,
          summary, tagline, poster_url, thumb_url, art_url, clearlogo_url, background_square_url,
          content_rating, studio, guid, synced_at, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, NOW(), true)
        ON CONFLICT (plex_rating_key) DO UPDATE SET
          title = EXCLUDED.title,
          year = EXCLUDED.year,
          tmdb_id = COALESCE(EXCLUDED.tmdb_id, plex_movies.tmdb_id),
          imdb_id = COALESCE(EXCLUDED.imdb_id, plex_movies.imdb_id),
          duration = EXCLUDED.duration,
          updated_at = EXCLUDED.updated_at,
          view_count = EXCLUDED.view_count,
          last_viewed_at = EXCLUDED.last_viewed_at,
          summary = EXCLUDED.summary,
          tagline = EXCLUDED.tagline,
          poster_url = EXCLUDED.poster_url,
          thumb_url = EXCLUDED.thumb_url,
          art_url = EXCLUDED.art_url,
          clearlogo_url = COALESCE(EXCLUDED.clearlogo_url, plex_movies.clearlogo_url),
          background_square_url = COALESCE(EXCLUDED.background_square_url, plex_movies.background_square_url),
          content_rating = EXCLUDED.content_rating,
          studio = EXCLUDED.studio,
          guid = EXCLUDED.guid,
          synced_at = NOW(),
          is_active = true
      `;

      const values = [
        movie.ratingKey,
        libraryKey,
        movie.title,
        movie.year || null,
        tmdbId,
        imdbId,
        movie.duration || null,
        movie.addedAt ? new Date(movie.addedAt * 1000) : null,
        movie.updatedAt ? new Date(movie.updatedAt * 1000) : null,
        movie.viewCount || 0,
        movie.lastViewedAt ? new Date(movie.lastViewedAt * 1000) : null,
        movie.summary || null,
        movie.tagline || null,
        this.buildImageUrl(movie.thumb),
        this.buildImageUrl(movie.thumb),
        this.buildImageUrl(movie.art),
        this.buildImageUrl(clearLogo),
        this.buildImageUrl(backgroundSquare),
        movie.contentRating || null,
        movie.studio || null,
        detailedGuid || movie.guid || null
      ];

      await this.pool.query(query, values);

      // Track stats based on whether this was new content
      if (isNew) {
        stats.moviesAdded++;
      } else {
        stats.moviesUpdated++;
      }

    } catch (error) {
      logger.error(`❌ Error syncing movie ${movie.title} (${movie.ratingKey}):`, error);
      stats.errors.push(`Movie sync error: ${movie.title} - ${error}`);
    }
  }

  /**
   * Sync individual TV show to database
   */
  private async syncTVShow(show: SyncPlexTVShow, libraryKey: string, stats: SyncStats, force = false): Promise<void> {
    try {
      // Phase 2: Check if TV show needs updating
      const { needsUpdate, isNew } = await this.tvShowNeedsUpdate(show);

      if (!needsUpdate && !force) {
        stats.tvShowsSkipped++;
        return; // Skip unchanged content
      }

      // Get detailed metadata for this show to access Guid field with TMDB/IMDB IDs
      let tmdbId: number | undefined;
      let imdbId: string | undefined;
      let detailedGuid: string | undefined;
      let clearLogo: string | undefined;
      let backgroundSquare: string | undefined;
      
      try {
        // Request XML format first to get Image elements (they're not always in JSON)
         
        const detailUrl = `${this.plexUrl}/library/metadata/${show.ratingKey}?X-Plex-Token=${this.plexToken}`;
        
        // Try XML first to get Image elements
        const xmlResponse = await plexFetch(detailUrl, {
          headers: { 'Accept': 'application/xml' },
          signal: AbortSignal.timeout(45000)
        });
        
        let xmlText: string | null = null;
        if (xmlResponse.ok) {
          xmlText = await xmlResponse.text();
        }
        
        // Also get JSON for other metadata
        const jsonResponse = await plexFetch(detailUrl, {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(45000)
        });
        
        if (jsonResponse.ok) {
           
          const detailData = await jsonResponse.json() as any;
          const detailedMetadata = detailData?.MediaContainer?.Metadata?.[0];
          
          if (detailedMetadata?.Guid) {
            // Extract IDs from the detailed Guid array (capital G)
            const guidExtractionResult = this.extractIdsFromDetailedGuid(detailedMetadata.Guid);
            tmdbId = guidExtractionResult.tmdbId;
            imdbId = guidExtractionResult.imdbId;
            
            // Store the first guid as a string for the database
            detailedGuid = detailedMetadata.Guid[0]?.id;
          }

          // Extract clearLogo and backgroundSquare from Image elements
          // First try to extract from XML (most reliable)
          if (xmlText) {
            try {
              // Parse XML to find Image elements
              // Match Image tags with type="clearLogo" and extract url attribute (attributes can be in any order)
              const clearLogoMatch = xmlText.match(/<Image[^>]*type=["']clearLogo["'][^>]*url=["']([^"']+)["']/i) ||
                                     xmlText.match(/<Image[^>]*url=["']([^"']+)["'][^>]*type=["']clearLogo["']/i);
              // Match Image tags with type="backgroundSquare" and extract url attribute
              const backgroundSquareMatch = xmlText.match(/<Image[^>]*type=["']backgroundSquare["'][^>]*url=["']([^"']+)["']/i) ||
                                            xmlText.match(/<Image[^>]*url=["']([^"']+)["'][^>]*type=["']backgroundSquare["']/i);
              
              if (clearLogoMatch && clearLogoMatch[1]) {
                clearLogo = clearLogoMatch[1].trim();
              }
              if (backgroundSquareMatch && backgroundSquareMatch[1]) {
                backgroundSquare = backgroundSquareMatch[1].trim();
              }
            } catch (xmlError) {
              logger.warn(`Failed to parse XML for show ${show.title}:`, xmlError);
            }
          }
          
          // Fallback to JSON extraction if XML didn't work
          if (detailedMetadata && (!clearLogo || !backgroundSquare)) {
            // Check multiple possible locations for Image array
            let images: PlexImage[] = [];
            
            // Try at metadata level first
            if (detailedMetadata.Image) {
              images = Array.isArray(detailedMetadata.Image) ? detailedMetadata.Image : [detailedMetadata.Image];
            } else if (detailedMetadata.image) {
              images = Array.isArray(detailedMetadata.image) ? detailedMetadata.image : [detailedMetadata.image];
            }
            
            // If not found, try at MediaContainer level
            if (images.length === 0 && detailData?.MediaContainer?.Image) {
              images = Array.isArray(detailData.MediaContainer.Image) 
                ? detailData.MediaContainer.Image 
                : [detailData.MediaContainer.Image];
            }
            
            // Also check if images are nested in MediaContainer but not at top level
            if (images.length === 0 && detailData?.MediaContainer?.Metadata) {
              const allMetadata = Array.isArray(detailData.MediaContainer.Metadata) 
                ? detailData.MediaContainer.Metadata 
                : [detailData.MediaContainer.Metadata];
              for (const meta of allMetadata) {
                if (meta?.Image) {
                  const metaImages = Array.isArray(meta.Image) ? meta.Image : [meta.Image];
                  images.push(...metaImages);
                }
              }
            }
            
            // Find clearLogo image (only if not already extracted from XML)
            if (!clearLogo) {
              const clearLogoImage = images.find((img: PlexImage) => {
                if (typeof img === 'string') {
                  return img.includes('clearLogo');
                }
                return img.type === 'clearLogo' || img.type === 'clearlogo';
              });
              if (clearLogoImage) {
                const extractedUrl = typeof clearLogoImage === 'string' ? clearLogoImage : (clearLogoImage.url || clearLogoImage.key);
                clearLogo = extractedUrl ? extractedUrl.trim() : show.clearLogo;
              } else {
                clearLogo = show.clearLogo;
              }
            }
            
            // Find backgroundSquare image (only if not already extracted from XML)
            // Plex uses type="backgroundSquare" but the URL path is "squareArt"
            if (!backgroundSquare) {
              const backgroundSquareImage = images.find((img: PlexImage) => {
                if (typeof img === 'string') {
                  return img.includes('squareArt') || img.includes('backgroundSquare');
                }
                return img.type === 'backgroundSquare' || 
                       img.type === 'squareArt' || 
                       img.type === 'backgroundsquare' || 
                       img.type === 'squareart';
              });
              if (backgroundSquareImage) {
                const extractedUrl = typeof backgroundSquareImage === 'string' 
                  ? backgroundSquareImage 
                  : (backgroundSquareImage.url || backgroundSquareImage.key);
                backgroundSquare = extractedUrl ? extractedUrl.trim() : show.backgroundSquare;
              } else {
                backgroundSquare = show.backgroundSquare;
              }
            }
          }
        }
      } catch (error) {
        logger.warn(`Failed to get detailed metadata for show ${show.title} (${show.ratingKey}):`, error);
        // Fall back to original show data
        const fallbackResult = this.extractIdsFromGuid(show.guid);
        tmdbId = fallbackResult.tmdbId;
        imdbId = fallbackResult.imdbId;
        detailedGuid = show.guid;
        clearLogo = show.clearLogo;
        backgroundSquare = show.backgroundSquare;
      }
      
      const query = `
        INSERT INTO plex_tv_shows (
          plex_rating_key, plex_library_key, title, year, tmdb_id, imdb_id,
          added_at, updated_at, summary, poster_url, thumb_url, art_url,
          clearlogo_url, background_square_url, content_rating, studio,
          season_count, episode_count, guid, synced_at, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, NOW(), true)
        ON CONFLICT (plex_rating_key) DO UPDATE SET
          title = EXCLUDED.title,
          year = EXCLUDED.year,
          tmdb_id = COALESCE(EXCLUDED.tmdb_id, plex_tv_shows.tmdb_id),
          imdb_id = COALESCE(EXCLUDED.imdb_id, plex_tv_shows.imdb_id),
          updated_at = EXCLUDED.updated_at,
          summary = EXCLUDED.summary,
          poster_url = EXCLUDED.poster_url,
          thumb_url = EXCLUDED.thumb_url,
          art_url = EXCLUDED.art_url,
          clearlogo_url = COALESCE(EXCLUDED.clearlogo_url, plex_tv_shows.clearlogo_url),
          background_square_url = COALESCE(EXCLUDED.background_square_url, plex_tv_shows.background_square_url),
          content_rating = EXCLUDED.content_rating,
          studio = EXCLUDED.studio,
          season_count = EXCLUDED.season_count,
          episode_count = EXCLUDED.episode_count,
          guid = EXCLUDED.guid,
          synced_at = NOW(),
          is_active = true
      `;

      const values = [
        show.ratingKey,
        libraryKey,
        show.title,
        show.year || null,
        tmdbId,
        imdbId,
        show.addedAt ? new Date(show.addedAt * 1000) : null,
        show.updatedAt ? new Date(show.updatedAt * 1000) : null,
        show.summary || null,
        this.buildImageUrl(show.thumb),
        this.buildImageUrl(show.thumb),
        this.buildImageUrl(show.art),
        this.buildImageUrl(clearLogo),
        this.buildImageUrl(backgroundSquare),
        show.contentRating || null,
        show.studio || null,
        show.seasonCount || 0,
        show.childCount || 0,
        detailedGuid || show.guid || null
      ];

      await this.pool.query(query, values);

      // Track stats based on whether this was new content
      if (isNew) {
        stats.tvShowsAdded++;
      } else {
        stats.tvShowsUpdated++;
      }

      // Sync episodes for this show (if we want episode-level data)
      if (await this.shouldSyncEpisodes()) {
        await this.syncShowEpisodes(show.ratingKey, stats);
      }

    } catch (error) {
      logger.error(`❌ Error syncing TV show ${show.title} (${show.ratingKey}):`, error);
      stats.errors.push(`TV show sync error: ${show.title} - ${error}`);
    }
  }

  /**
   * Sync episodes for a specific show
   */
  private async syncShowEpisodes(showRatingKey: string, stats: SyncStats): Promise<void> {
    try {
      logger.info(`📺 Syncing episodes for show ${showRatingKey}...`);
      
      // Get episodes from Plex API
      const episodes = await plexLibraryService.getEpisodesForShow(showRatingKey);
      
      if (episodes.length === 0) {
        logger.info(`📺 No episodes found for show ${showRatingKey}`);
        return;
      }
      
      logger.info(`📺 Found ${episodes.length} episodes for show ${showRatingKey}`);
      
      // Sync each episode to database
      for (const episode of episodes) {
        try {
          // Check if episode already exists
          const existingQuery = `
            SELECT id FROM plex_tv_episodes 
            WHERE plex_rating_key = $1 AND is_active = true
          `;
          const existingResult = await this.pool.query(existingQuery, [episode.ratingKey]);
          
          if (existingResult.rows.length > 0) {
            // Update existing episode
            const updateQuery = `
              UPDATE plex_tv_episodes SET
                show_rating_key = $2,
                title = $3,
                season_number = $4,
                episode_number = $5,
                duration = $6,
                added_at = $7,
                updated_at = $8,
                view_count = $9,
                last_viewed_at = $10,
                summary = $11,
                thumb_url = $12,
                air_date = $13,
                synced_at = CURRENT_TIMESTAMP
              WHERE plex_rating_key = $1
            `;
            
            await this.pool.query(updateQuery, [
              episode.ratingKey,
              episode.grandparentRatingKey,
              episode.title,
              episode.parentIndex,
              episode.index,
              episode.duration,
              episode.addedAt ? new Date(episode.addedAt * 1000) : null,
              episode.updatedAt ? new Date(episode.updatedAt * 1000) : null,
              episode.viewCount,
              episode.lastViewedAt ? new Date((episode.lastViewedAt as number) * 1000) : null,
              episode.summary,
              episode.thumb,
              plexAirDate(episode.originallyAvailableAt)
            ]);
            
            stats.episodesUpdated++;
          } else {
            // Insert new episode
            const insertQuery = `
              INSERT INTO plex_tv_episodes (
                plex_rating_key, show_rating_key, title,
                season_number, episode_number, duration, added_at, updated_at,
                view_count, last_viewed_at, summary, thumb_url, air_date,
                is_active, synced_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, true, CURRENT_TIMESTAMP)
            `;
            
            await this.pool.query(insertQuery, [
              episode.ratingKey,
              episode.grandparentRatingKey,
              episode.title,
              episode.parentIndex,
              episode.index,
              episode.duration,
              episode.addedAt ? new Date(episode.addedAt * 1000) : null,
              episode.updatedAt ? new Date(episode.updatedAt * 1000) : null,
              episode.viewCount,
              episode.lastViewedAt ? new Date((episode.lastViewedAt as number) * 1000) : null,
              episode.summary,
              episode.thumb,
              plexAirDate(episode.originallyAvailableAt)
            ]);
            
            stats.episodesAdded++;
          }
          
          stats.episodesProcessed++;
        } catch (episodeError) {
          logger.error(`❌ Error syncing episode ${episode.ratingKey}:`, episodeError);
          stats.errors.push(`Episode sync error for ${episode.ratingKey} - ${episodeError}`);
        }
      }
      
      logger.info(`📺 Completed episode sync for show ${showRatingKey}: ${stats.episodesAdded} added, ${stats.episodesUpdated} updated`);
      
    } catch (error) {
      logger.error(`❌ Error syncing episodes for show ${showRatingKey}:`, error);
      stats.errors.push(`Episode sync error for show ${showRatingKey} - ${error}`);
    }
  }

  /** Deactivate rows for content Plex no longer returns.
   *
   * Deactivation is scoped to the rating keys this scan actually saw, never to
   * `synced_at` staleness. `syncMovie` skips the database write for unchanged
   * content (the Phase 2 optimization), so an unchanged movie is seen by the
   * scan but keeps an old `synced_at` — the previous `synced_at < NOW() - 2
   * hours` rule read every one of those as removed from Plex. A forced full
   * sync on 2026-08-09 deactivated 1690 of 1717 movies that way, and since
   * availability resolves only from `plex_movies`, the whole library reported
   * as not on Plex.
   *
   * The guards below exist because an incomplete scan is far more likely to
   * mean "we couldn't ask Plex" than "the library is empty". Acting on one
   * turns a Plex outage into a library-wide false removal — the same failure
   * the `probeFailed` plumbing prevents on the availability path. */
  private async markInactiveContent(
    stats: SyncStats,
    movieCoverage: ScanCoverage,
    showCoverage: ScanCoverage
  ): Promise<void> {
    try {
      if (stats.errors.length > 0) {
        logger.warn('⚠️  Skipping deactivation: a library failed to sync, so the scan is incomplete');
        return;
      }

      stats.moviesDeactivated = (await this.deactivateMissing(
        'plex_movies',
        movieCoverage,
        'movies'
      )).length;
      const removedShows = await this.deactivateMissing(
        'plex_tv_shows',
        showCoverage,
        'TV shows'
      );
      stats.tvShowsDeactivated = removedShows.length;
      if (removedShows.length > 0) {
        stats.episodesDeactivated += await this.cascadeShowRemoval(removedShows);
      }

      if (stats.moviesDeactivated > 0 || stats.tvShowsDeactivated > 0) {
        logger.info(`🗑️  Marked ${stats.moviesDeactivated} movies and ${stats.tvShowsDeactivated} TV shows as inactive`);
      }

    } catch (error) {
      logger.error('❌ Error marking inactive content:', error);
      stats.errors.push(`Mark inactive error: ${error}`);
    }
  }

  /** Record a sync timestamp without letting the settings layer abort the sync.
   *
   * `settingsService.updateSetting` throws when the key has no row, so on a
   * schema that predates the migration adding it — a rollback, or a database
   * restored from an older dump — an unguarded write would throw past the
   * remaining work in performSync (cache invalidation, newsletter recipient
   * sync) on every single run. The sync itself succeeded; a missing bookkeeping
   * row shouldn't undo it. */
  private async persistSyncTimestamp(key: string, value: string): Promise<void> {
    try {
      await settingsService.updateSetting(key, value);
    } catch (error) {
      logger.warn(`⚠️  Could not record ${key} (continuing): ${error instanceof Error ? error.message : error}`);
    }
  }

  /** Deactivate active rows in `table` whose rating key wasn't seen this scan,
   * returning the rows it deactivated.
   * An incomplete or empty scan deactivates nothing — see markInactiveContent. */
  private async deactivateMissing(
    table: 'plex_movies' | 'plex_tv_shows',
    coverage: ScanCoverage,
    label: string
  ): Promise<Array<{ plex_rating_key: string; tmdb_id: number | null }>> {
    if (!coverage.complete) {
      logger.warn(`⚠️  Skipping ${label} deactivation: a library could not be fully enumerated`);
      return [];
    }
    if (coverage.ratingKeys.size === 0) {
      logger.warn(`⚠️  Skipping ${label} deactivation: Plex returned no items this scan`);
      return [];
    }

    // Table name is a literal union, never caller input.
    const result = await this.pool.query(
      `UPDATE ${table}
       SET is_active = false
       WHERE is_active = true
         AND NOT (plex_rating_key = ANY($1::text[]))
       RETURNING plex_rating_key, tmdb_id`,
      [Array.from(coverage.ratingKeys)]
    );
    return result.rows ?? [];
  }

  /** Follow a show's removal from Plex through to what still describes it.
   *
   * Episode sync walks only the shows Plex returns, so a removed show's episodes
   * are never revisited and would stay `is_active = true` forever. Its
   * `tv_show_cache` entry is likewise only rewritten on expiry, so until then the
   * show page keeps reporting it as on Plex. Returns the episodes deactivated. */
  private async cascadeShowRemoval(
    removedShows: Array<{ plex_rating_key: string; tmdb_id: number | null }>
  ): Promise<number> {
    const episodeResult = await this.pool.query(
      `UPDATE plex_tv_episodes
       SET is_active = false
       WHERE is_active = true
         AND show_rating_key = ANY($1::text[])`,
      [removedShows.map(show => show.plex_rating_key)]
    );

    for (const show of removedShows) {
      if (show.tmdb_id) await tvShowCacheService.invalidateTVShow(show.tmdb_id);
    }

    return episodeResult.rowCount || 0;
  }

  /**
   * Extract TMDB and IMDB IDs from detailed Plex Guid array (capital G)
   */
  private extractIdsFromDetailedGuid(guids: Array<{ id: string }>): { tmdbId?: number; imdbId?: string } {
    if (!guids || !Array.isArray(guids)) {
      logger.info(`🔍 DEBUG: No detailed guids array provided`);
      return {};
    }

    let tmdbId: number | undefined;
    let imdbId: string | undefined;

    for (const guid of guids) {
      if (!guid?.id) continue;

      // Extract TMDB ID (format: tmdb://12345)
      const tmdbMatch = guid.id.match(/tmdb:\/\/(\d+)/);
      if (tmdbMatch) {
        tmdbId = parseInt(tmdbMatch[1]);
      }

      // Extract IMDB ID (format: imdb://tt1234567)
      const imdbMatch = guid.id.match(/imdb:\/\/(tt\d+)/);
      if (imdbMatch) {
        imdbId = imdbMatch[1];
      }
    }

    return { tmdbId, imdbId };
  }

  /**
   * Extract TMDB and IMDB IDs from Plex guid (legacy fallback)
   */
  private extractIdsFromGuid(guid?: string): { tmdbId?: number; imdbId?: string } {
    if (!guid) return {};

    let tmdbId: number | undefined;
    let imdbId: string | undefined;

    // Extract TMDB ID (format: com.plexapp.agents.themoviedb://12345)
    const tmdbMatch = guid.match(/themoviedb:\/\/(\d+)/);
    if (tmdbMatch) {
      tmdbId = parseInt(tmdbMatch[1]);
    }

    // Extract IMDB ID (format: com.plexapp.agents.imdb://tt1234567)
    const imdbMatch = guid.match(/imdb:\/\/(tt\d+)/);
    if (imdbMatch) {
      imdbId = imdbMatch[1];
    }

    return { tmdbId, imdbId };
  }

  /**
   * Build full image URL from Plex thumbnail path
   */
  private buildImageUrl(thumb?: string): string | null {
    if (!thumb) return null;
    
    // Trim whitespace to prevent malformed URLs
    const trimmedThumb = thumb.trim();
    if (!trimmedThumb) return null;
    
    // If it's already a full URL, return as-is (trimmed)
    if (trimmedThumb.startsWith('http')) {
      return trimmedThumb;
    }
    
    // If it's a Plex path, construct full URL
     
    const baseUrl = this.plexUrl;
     
    const token = this.plexToken;
    
    if (baseUrl && token && trimmedThumb.startsWith('/')) {
      return `${baseUrl}${trimmedThumb}?X-Plex-Token=${token}`;
    }
    
    return trimmedThumb;
  }

  /**
   * Determine if full scan should be performed
   */
  private async shouldPerformFullScan(): Promise<boolean> {
    try {
      // Measured against the last *full* scan, not the last sync of any kind:
      // the hourly incremental sync rewrites plex_sync_last_run every time, so
      // reading that key here meant hoursSinceLastRun was always ~1 and the
      // interval could never elapse. Full scans stopped happening entirely.
      const lastFullRunSetting = await settingsService.getSetting('plex_sync_last_full_run');
      const fullScanHours = await this.getFullScanInterval();

      // Falls back to the in-process timestamp when the setting is absent or
      // empty, so a settings row that can't be persisted costs one full scan
      // per restart rather than one every tick.
      const lastFullRunMs = lastFullRunSetting?.value
        ? new Date(lastFullRunSetting.value).getTime()
        : this.lastFullScanAt;

      if (lastFullRunMs === null || Number.isNaN(lastFullRunMs)) {
        return true; // Never completed a full scan
      }

      const hoursSinceLastFullRun = (Date.now() - lastFullRunMs) / (1000 * 60 * 60);

      return hoursSinceLastFullRun >= fullScanHours;
    } catch (error) {
      logger.error('Error determining scan type:', error);
      return true; // Default to full scan
    }
  }

  /**
   * Check if episodes should be synced
   */
  private async shouldSyncEpisodes(): Promise<boolean> {
    // Enable episode sync for proper watch status functionality
    // This is needed for episode-level watch indicators to work
    return true;
  }

  /**
   * Invalidate related caches after sync
   *
   * @param context - Optional context to control invalidation scope:
   *   - reason: 'watch-status' → Only invalidate recently-added caches (lightweight, frequent events)
   *   - reason: 'library-new' → Invalidate ALL enriched caches + targeted TV show cache
   *   - reason: 'full-sync' or undefined → Invalidate ALL enriched caches (full sync default)
   */
  private async invalidateRelatedCaches(context?: {
    type?: 'movie' | 'show';
    ratingKey?: string;
    reason?: 'library-new' | 'watch-status' | 'full-sync';
  }): Promise<void> {
    try {
      // Always invalidate recently-added caches
      const recentlyAddedKeys = [
        'recently_added_plex',
        'recently_added_plex_enriched',
        'recently-added-plex-tv',
        'recently_added_plex_tv_enriched',
      ];
      await Promise.all(recentlyAddedKeys.map(key => this.apiCacheService.invalidateCache(key)));

      // For watch-status events, only invalidate recently-added caches (avoid unnecessary churn)
      if (context?.reason === 'watch-status') {
        logger.info('🗑️  Invalidated recently-added caches after watch-status update');
        return;
      }

      // For library-new and full-sync events, also invalidate all enriched caches
      // that contain isAvailableOnPlex data
      const enrichedKeys = [
        'trending_enriched',
        'in_theaters_enriched',
        'streaming_movies_enriched',
        'streaming_tv_enriched',
        'featured-tv',
      ];
      await Promise.all(enrichedKeys.map(key => this.apiCacheService.invalidateCache(key)));

      // Bulk-invalidate all related movie/TV show enriched caches (pattern-based)
      const [relatedMoviesCount, relatedTVCount] = await Promise.all([
        this.apiCacheService.invalidateCacheByType('related_movies_enriched'),
        this.apiCacheService.invalidateCacheByType('related_tv_shows_enriched'),
      ]);

      const allInvalidated = [...recentlyAddedKeys, ...enrichedKeys];
      if (relatedMoviesCount > 0) allInvalidated.push(`related_movies_enriched (${relatedMoviesCount} entries)`);
      if (relatedTVCount > 0) allInvalidated.push(`related_tv_shows_enriched (${relatedTVCount} entries)`);

      // For library-new TV show events, also invalidate the specific tv_show_cache entry
      if (context?.reason === 'library-new' && context.type === 'show' && context.ratingKey) {
        try {
          const result = await this.pool.query(
            'SELECT tmdb_id FROM plex_tv_shows WHERE plex_rating_key = $1 AND tmdb_id IS NOT NULL',
            [context.ratingKey]
          );
          if (result.rows.length > 0 && result.rows[0].tmdb_id) {
            const tmdbId = result.rows[0].tmdb_id;
            await tvShowCacheService.invalidateTVShow(tmdbId);
            allInvalidated.push(`tv_show_cache (tmdb:${tmdbId})`);
          }
        } catch (tvCacheError) {
          logger.warn('Failed to invalidate TV show cache entry:', tvCacheError);
        }
      }

      logger.info(`🗑️  Invalidated ${allInvalidated.length} cache keys after ${context?.reason || 'sync'}: ${allInvalidated.join(', ')}`);
    } catch (error) {
      logger.warn('Failed to invalidate caches after sync:', error);
    }
  }

  /**
   * Get empty stats object
   */
  private getEmptyStats(): SyncStats {
    return {
      moviesProcessed: 0,
      moviesAdded: 0,
      moviesUpdated: 0,
      moviesSkipped: 0,
      moviesDeactivated: 0,
      tvShowsProcessed: 0,
      tvShowsAdded: 0,
      tvShowsUpdated: 0,
      tvShowsSkipped: 0,
      tvShowsDeactivated: 0,
      episodesProcessed: 0,
      episodesAdded: 0,
      episodesUpdated: 0,
      episodesDeactivated: 0,
      duration: 0,
      errors: []
    };
  }

  // Settings helper methods
  private async isSyncEnabled(): Promise<boolean> {
    try {
      const setting = await settingsService.getSetting('plex_sync_enabled');
      return setting?.value === 'true';
    } catch (error) {
      logger.error('Error checking sync enabled setting:', error);
      return false;
    }
  }

  private async getSyncInterval(): Promise<number> {
    try {
      const setting = await settingsService.getSetting('plex_sync_interval_minutes');
      const minutes = parseInt(setting?.value || '60');
      return isNaN(minutes) || minutes < 15 ? 60 : minutes;
    } catch (error) {
      logger.error('Error getting sync interval setting:', error);
      return 60;
    }
  }

  private async getFullScanInterval(): Promise<number> {
    try {
      const setting = await settingsService.getSetting('plex_sync_full_scan_hours');
      const hours = parseInt(setting?.value || '24');
      return isNaN(hours) || hours < 12 ? 24 : hours;
    } catch (error) {
      logger.error('Error getting full scan interval setting:', error);
      return 24;
    }
  }

  /**
   * Convert a single PlexService movie to sync service format
   */
  private convertToSyncMovie(movie: import('./plexUtils').PlexMovie, libraryKey: string): SyncPlexMovie {
    return {
      ratingKey: movie.ratingKey,
      libraryKey: libraryKey,
      title: movie.title,
      year: movie.year,
      duration: movie.duration || 0,
      addedAt: movie.addedAt,
      updatedAt: movie.updatedAt,
      summary: movie.summary,
      rating: movie.rating,
      clearLogo: movie.clearLogo,
      backgroundSquare: movie.backgroundSquare,
      studio: '',
      guid: movie.guid
    };
  }

  /**
   * Convert a single PlexService TV show to sync service format
   */
  private convertToSyncTVShow(show: import('./plexUtils').PlexTVShow, libraryKey: string): SyncPlexTVShow {
    return {
      ratingKey: show.ratingKey,
      libraryKey: libraryKey,
      title: show.title,
      year: show.year,
      addedAt: show.addedAt,
      updatedAt: show.updatedAt,
      summary: show.summary,
      rating: show.rating,
      clearLogo: show.clearLogo,
      backgroundSquare: show.backgroundSquare,
      studio: '',
      guid: show.guid
    };
  }

  /**
   * Convert PlexService movies to sync service format
   */
  private convertToSyncMovies(movies: import('./plexUtils').PlexMovie[]): SyncPlexMovie[] {
    return movies.map(movie => ({
      ratingKey: movie.ratingKey,
      libraryKey: movie.key, // Use key as libraryKey
      title: movie.title,
      year: movie.year,
      duration: movie.duration || 0,
      addedAt: movie.addedAt,
      updatedAt: movie.updatedAt,
      summary: movie.summary,
      rating: movie.rating,
      clearLogo: movie.clearLogo,
      backgroundSquare: movie.backgroundSquare,
      studio: '',
      guid: movie.guid
    }));
  }

  /**
   * Convert sync service movies back to PlexService format
   */
  private convertFromSyncMovies(movies: SyncPlexMovie[]): import('./plexUtils').PlexMovie[] {
    return movies.map(movie => ({
      key: movie.libraryKey,
      ratingKey: movie.ratingKey,
      title: movie.title,
      year: movie.year || 0,
      addedAt: movie.addedAt || 0,
      updatedAt: movie.updatedAt || 0,
      summary: movie.summary,
      rating: movie.rating,
      duration: movie.duration,
      clearLogo: movie.clearLogo,
      backgroundSquare: movie.backgroundSquare,
      guid: movie.guid
    }));
  }

  /**
   * Convert PlexService TV shows to sync service format
   */
  private convertToSyncTVShows(shows: import('./plexUtils').PlexTVShow[]): SyncPlexTVShow[] {
    return shows.map(show => ({
      ratingKey: show.ratingKey,
      libraryKey: show.key, // Use key as libraryKey
      title: show.title,
      year: show.year,
      addedAt: show.addedAt,
      updatedAt: show.updatedAt,
      summary: show.summary,
      rating: show.rating,
      clearLogo: show.clearLogo,
      backgroundSquare: show.backgroundSquare,
      studio: '',
      guid: show.guid
    }));
  }

  /**
   * Convert sync service TV shows back to PlexService format
   */
  private convertFromSyncTVShows(shows: SyncPlexTVShow[]): import('./plexUtils').PlexTVShow[] {
    return shows.map(show => ({
      key: show.libraryKey,
      ratingKey: show.ratingKey,
      title: show.title,
      year: show.year || 0,
      addedAt: show.addedAt || 0,
      updatedAt: show.updatedAt || 0,
      summary: show.summary,
      rating: show.rating,
      clearLogo: show.clearLogo,
      backgroundSquare: show.backgroundSquare,
      guid: show.guid
    }));
  }

  /**
   * Filter movies to only those that have changed recently (for incremental sync)
   */
  private async filterRecentlyChangedMovies(movies: SyncPlexMovie[]): Promise<SyncPlexMovie[]> {
    try {
      // Get last sync time from settings
      const lastSyncSetting = await settingsService.getSetting('plex_sync_last_run');
      if (!lastSyncSetting?.value) {
        logger.info(`🔄 No previous sync time found, processing all ${movies.length} movies`);
        return movies;
      }

      const lastSyncTime = new Date(lastSyncSetting.value);
      // Add 2-hour buffer to catch any items that might have been missed
      const cutoffTime = new Date(lastSyncTime.getTime() - (2 * 60 * 60 * 1000));

      // Filter movies updated since last sync
      const recentMovies = movies.filter(movie => {
        if (!movie.updatedAt) return true; // Include if no timestamp (safer)
        const movieUpdated = new Date(movie.updatedAt * 1000);
        return movieUpdated > cutoffTime;
      });

      logger.info(`🎯 Filtered movies: ${recentMovies.length} changed since ${cutoffTime.toISOString()}`);
      return recentMovies;
    } catch (error) {
      logger.warn('Error filtering movies, processing all:', error);
      return movies; // Fail-safe: process all if filtering fails
    }
  }

  /**
   * Filter TV shows to only those that have changed recently (for incremental sync)  
   */
  private async filterRecentlyChangedTVShows(shows: SyncPlexTVShow[]): Promise<SyncPlexTVShow[]> {
    try {
      // Get last sync time from settings
      const lastSyncSetting = await settingsService.getSetting('plex_sync_last_run');
      if (!lastSyncSetting?.value) {
        logger.info(`🔄 No previous sync time found, processing all ${shows.length} TV shows`);
        return shows;
      }

      const lastSyncTime = new Date(lastSyncSetting.value);
      // Add 2-hour buffer to catch any items that might have been missed
      const cutoffTime = new Date(lastSyncTime.getTime() - (2 * 60 * 60 * 1000));

      // Filter shows updated since last sync
      const recentShows = shows.filter(show => {
        if (!show.updatedAt) return true; // Include if no timestamp (safer)
        const showUpdated = new Date(show.updatedAt * 1000);
        return showUpdated > cutoffTime;
      });

      logger.info(`📺 Filtered TV shows: ${recentShows.length} changed since ${cutoffTime.toISOString()}`);
      return recentShows;
    } catch (error) {
      logger.warn('Error filtering TV shows, processing all:', error);
      return shows; // Fail-safe: process all if filtering fails
    }
  }
}

/**
 * Factory function to create sync service instance
 */
export function createPlexSyncService(pool: Pool): PlexSyncService {
  return PlexSyncService.getInstance(pool);
}

/**
 * Get the existing PlexSyncService instance (Phase 3: Webhook support)
 * Used by webhooks to trigger single-item syncs
 */
export function getPlexSyncService(pool: Pool): PlexSyncService {
  return PlexSyncService.getInstance(pool);
}

// Export types for use in other modules
export type { SyncStats };