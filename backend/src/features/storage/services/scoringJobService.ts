import { createServiceLogger } from '../../../utils/logger';
import settingsService from '../../admin/services/settingsService';
import mediaDataAggregationService, { WatchAggregationContext } from './mediaDataAggregationService';
import deletionScoringService from './deletionScoringService';
import { pool } from '../../../shared/database/db';

const logger = createServiceLogger('ScoringJob');

/**
 * Bump this when a code change alters how scores are calculated
 * (deletionScoringService, mediaDataAggregationService). The next start then
 * rescores the library once even if the last run was recent. Weight changes
 * made in Settings force a rescore on their own (`restart({ force: true })`),
 * and admins can always run one from the Storage page.
 */
export const SCORING_RULES_VERSION = '1';

const LAST_COMPLETED_KEY = 'deletion_scoring_last_completed_at';
const RULES_VERSION_KEY = 'deletion_scoring_rules_version';
const HOUR_MS = 60 * 60 * 1000;

interface StartupPlan {
  /** Run a full recalculation as part of startup. */
  runNow: boolean;
  /** Delay until the first scheduled run; the interval repeats from there. */
  delayMs: number;
}

export interface RecalculationProgress {
  isCalculating: boolean;
  phase: 'movies' | 'tv' | 'complete' | 'idle';
  current: number;
  total: number;
  moviesProcessed: number;
  moviesTotal: number;
  tvShowsProcessed: number;
  tvShowsTotal: number;
}

export class ScoringJobService {
  private static instance: ScoringJobService;
  private intervalId: NodeJS.Timeout | null = null;
  private firstRunTimeoutId: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;
  private isCalculating: boolean = false;
  private shouldCancel: boolean = false;
  private progress: RecalculationProgress = {
    isCalculating: false,
    phase: 'idle',
    current: 0,
    total: 0,
    moviesProcessed: 0,
    moviesTotal: 0,
    tvShowsProcessed: 0,
    tvShowsTotal: 0
  };

  private constructor() {}

  public static getInstance(): ScoringJobService {
    if (!ScoringJobService.instance) {
      ScoringJobService.instance = new ScoringJobService();
    }
    return ScoringJobService.instance;
  }

  /**
   * Start periodic score recalculation if enabled
   */
  public async start(options: { force?: boolean } = {}): Promise<void> {
    try {
      const isEnabled = await this.isScoringEnabled();
      if (!isEnabled) {
        logger.info('Deletion scoring is disabled in settings');
        return;
      }

      if (this.isRunning) {
        logger.info('Scoring job is already running');
        return;
      }

      const intervalHours = await this.getScoringInterval();
      await this.startWithSettings(true, intervalHours, options.force ?? false);
    } catch (error) {
      logger.error('Failed to start scoring job:', error);
    }
  }

  /**
   * Decide whether the startup pass should run now, and if not, how long until
   * the next one is due.
   *
   * The last run is read from `deletion_scoring_last_completed_at`, stamped only
   * when a full recalculation finishes. It used to be inferred from
   * `media_deletion_scores` (MIN vs MAX of `last_calculated`, "partial" if more
   * than an hour apart), but rows a run never rewrites (titles that left the
   * library, titles with no aggregated data) keep their old timestamps, so that
   * gap was permanent and every restart, i.e. every deploy, rescored the whole
   * library.
   */
  private async getStartupPlan(intervalHours: number): Promise<StartupPlan> {
    const intervalMs = intervalHours * HOUR_MS;

    const rulesVersion = await this.readSetting(RULES_VERSION_KEY);
    // An empty value means no run has been stamped yet (first start after
    // migration 216); only a different recorded version forces a run.
    if (rulesVersion && rulesVersion !== SCORING_RULES_VERSION) {
      logger.info(
        `Scoring rules changed (${rulesVersion} -> ${SCORING_RULES_VERSION}), will rescore on startup`
      );
      return { runNow: true, delayMs: intervalMs };
    }

    const lastCompleted = await this.getLastCompletedRun();
    if (!lastCompleted) {
      logger.info('No completed score calculation recorded, will run on startup');
      return { runNow: true, delayMs: intervalMs };
    }

    const elapsedMs = Date.now() - lastCompleted.getTime();
    const hoursAgo = (elapsedMs / HOUR_MS).toFixed(1);
    if (elapsedMs >= intervalMs) {
      logger.info(
        `Last calculation finished ${hoursAgo} hours ago (interval: ${intervalHours} hours), will run on startup`
      );
      return { runNow: true, delayMs: intervalMs };
    }

    const delayMs = intervalMs - elapsedMs;
    logger.info(
      `Last calculation finished ${hoursAgo} hours ago (interval: ${intervalHours} hours), ` +
      `skipping startup run; next run in ${(delayMs / HOUR_MS).toFixed(1)} hours`
    );
    return { runNow: false, delayMs };
  }

  /**
   * When the last full recalculation finished. Falls back to the newest score
   * row only until the first stamped run (databases scored before migration
   * 216), so the first deploy with this change doesn't rescore either.
   */
  private async getLastCompletedRun(): Promise<Date | null> {
    const stamped = await this.readSetting(LAST_COMPLETED_KEY);
    if (stamped) {
      const parsed = new Date(stamped);
      if (!Number.isNaN(parsed.getTime())) return parsed;
      logger.warn(`Ignoring unparseable ${LAST_COMPLETED_KEY} value: ${stamped}`);
    }

    try {
      const result = await pool.query('SELECT MAX(last_calculated) AS newest FROM media_deletion_scores');
      const newest = result.rows[0]?.newest;
      return newest ? new Date(newest) : null;
    } catch (error) {
      logger.warn('Failed to read last score calculation time:', error);
      return null;
    }
  }

  private async readSetting(key: string): Promise<string | null> {
    try {
      const setting = await settingsService.getSetting(key);
      return setting ? setting.value ?? '' : null;
    } catch (error) {
      logger.warn(`Failed to read ${key}:`, error);
      return null;
    }
  }

  /** Record a finished full run so the next restart can skip it. */
  private async recordCompletedRun(): Promise<void> {
    const completedAt = new Date().toISOString();
    for (const [key, value] of [[LAST_COMPLETED_KEY, completedAt], [RULES_VERSION_KEY, SCORING_RULES_VERSION]]) {
      try {
        await settingsService.updateSetting(key, value);
      } catch (error) {
        logger.warn(`Could not record ${key} (continuing):`, error);
      }
    }
  }

  /**
   * Start with explicit settings (bypasses database checks)
   */
  public async startWithSettings(enabled: boolean, intervalHours: number, force: boolean = false): Promise<void> {
    try {
      if (!enabled) {
        logger.info('Scoring job is disabled (explicit setting)');
        return;
      }

      if (this.isRunning) {
        logger.info('Scoring job is already running');
        return;
      }

      const intervalMs = intervalHours * HOUR_MS;

      logger.info(`Starting deletion scoring job - recalculating every ${intervalHours} hours`);

      const plan = force
        ? { runNow: true, delayMs: intervalMs }
        : await this.getStartupPlan(intervalHours);
      if (force) logger.info('Forced score recalculation on start');

      // Arm the schedule BEFORE kicking off the startup pass, and never await
      // the pass. `index.ts` does `await scoringJobService.start()` partway
      // through boot, so awaiting a full-library walk here (measured: 4m44s
      // for 1727 movies + 89 shows) held back `pushNotificationService` and
      // `apnsService` initialization while the availability scheduler was
      // already sending notifications. Never re-await this.
      //
      // When the startup pass is skipped, the first run is due when the last
      // one plus the interval says so, not a full interval after boot: deploys
      // more often than the interval would otherwise push it back forever.
      this.firstRunTimeoutId = setTimeout(() => {
        this.firstRunTimeoutId = null;
        this.runInBackground('Scheduled');
        this.intervalId = setInterval(() => this.runInBackground('Scheduled'), intervalMs);
      }, plan.delayMs);

      this.isRunning = true;

      if (plan.runNow) {
        this.runInBackground('Startup');
      }
    } catch (error) {
      logger.error('Failed to start scoring job with explicit settings:', error);
    }
  }

  /**
   * Stop the scoring job
   */
  public stop(): void {
    if (this.firstRunTimeoutId) {
      clearTimeout(this.firstRunTimeoutId);
      this.firstRunTimeoutId = null;
    }
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.isRunning = false;
    logger.info('Scoring job stopped');
  }

  /**
   * Restart the scoring job (useful when settings change). Pass `force` when
   * the change alters scores (e.g. new weights), so they are recalculated now
   * instead of at the next scheduled run.
   */
  public async restart(options: { force?: boolean } = {}): Promise<void> {
    this.stop();
    await this.start(options);
  }

  /** Detached run: progress is reported via `getProgress()`, failures are logged. */
  private runInBackground(label: string): void {
    void this.recalculateAllScores().catch((error) => {
      logger.error(`${label} score recalculation failed:`, error);
    });
  }

  /**
   * Get current status
   */
  public getStatus(): { isRunning: boolean; isCalculating: boolean; intervalHours?: number } {
    return {
      isRunning: this.isRunning,
      isCalculating: this.isCalculating,
      intervalHours: this.isRunning ? undefined : undefined // Will be populated in API endpoint
    };
  }

  /**
   * Get current recalculation progress
   */
  public getProgress(): RecalculationProgress {
    return { ...this.progress };
  }

  /**
   * Manually trigger score recalculation
   */
  public async triggerManualRecalculation(): Promise<{ moviesProcessed: number; tvShowsProcessed: number }> {
    logger.info('Manual score recalculation triggered');
    this.shouldCancel = false; // Reset cancel flag
    return await this.recalculateAllScores();
  }

  /**
   * Cancel the current recalculation
   */
  public cancelRecalculation(): void {
    if (this.isCalculating) {
      logger.info('Cancelling score recalculation...');
      this.shouldCancel = true;
    }
  }

  /**
   * Check if recalculation should be cancelled
   */
  public getShouldCancel(): boolean {
    return this.shouldCancel;
  }

  /**
   * Recalculate scores for all media
   */
  private async recalculateAllScores(): Promise<{ moviesProcessed: number; tvShowsProcessed: number }> {
    if (this.isCalculating) {
      logger.warn('Score recalculation already in progress, skipping');
      return { moviesProcessed: 0, tvShowsProcessed: 0 };
    }

    this.isCalculating = true;
    let moviesProcessed = 0;
    let tvShowsProcessed = 0;

    try {
      logger.info('Starting full score recalculation...');

      // Process movies
      logger.info('Processing movies...');
      const movies = await mediaDataAggregationService.getAllMediaForScoring('movie');
      logger.info(`Found ${movies.length} movies to score`);

      // Initialize progress for movies phase
      this.progress = {
        isCalculating: true,
        phase: 'movies',
        current: 0,
        total: movies.length + (await mediaDataAggregationService.getAllMediaForScoring('tv')).length,
        moviesProcessed: 0,
        moviesTotal: movies.length,
        tvShowsProcessed: 0,
        tvShowsTotal: 0
      };

      // Pre-fetch the Plex user list + their tokens once for the whole run
      // so per-item watch aggregation doesn't refetch N times. Skipped when
      // there's nothing to score (common at first boot before Plex sync
      // has populated the scoring tables).
      const watchContext = this.progress.total > 0
        ? await mediaDataAggregationService.buildWatchAggregationContext()
        : undefined;
      if (watchContext) {
        logger.info(`Pre-fetched ${watchContext.plexUsers.length} Plex users and ${watchContext.userTokensByPlexId.size} user tokens for batch aggregation`);
      }

      for (const movie of movies) {
        // Check for cancellation
        if (this.shouldCancel) {
          logger.info(`Recalculation cancelled during movies phase. Processed ${moviesProcessed}/${movies.length} movies.`);
          this.progress.phase = 'idle';
          this.progress.isCalculating = false;
          this.isCalculating = false;
          this.shouldCancel = false;
          return { moviesProcessed, tvShowsProcessed: 0 };
        }

        try {
          await this.calculateAndSaveScore(
            movie.plexRatingKey,
            'movie',
            movie.tmdbId,
            movie.title,
            movie.year,
            watchContext
          );
          moviesProcessed++;
          this.progress.moviesProcessed = moviesProcessed;
          this.progress.current = moviesProcessed;

          // Log progress every 50 items
          if (moviesProcessed % 50 === 0) {
            logger.info(`Processed ${moviesProcessed}/${movies.length} movies...`);
          }
        } catch (error) {
          logger.error(`Failed to score movie ${movie.plexRatingKey}:`, error);
          // Continue with next item
        }
      }

      logger.info(`Completed movies: ${moviesProcessed}/${movies.length} processed`);

      // Process TV shows
      logger.info('Processing TV shows...');
      const tvShows = await mediaDataAggregationService.getAllMediaForScoring('tv');
      logger.info(`Found ${tvShows.length} TV shows to score`);

      // Update progress for TV phase
      this.progress.phase = 'tv';
      this.progress.tvShowsTotal = tvShows.length;
      this.progress.total = movies.length + tvShows.length;

      for (const tvShow of tvShows) {
        // Check for cancellation
        if (this.shouldCancel) {
          logger.info(`Recalculation cancelled during TV shows phase. Processed ${tvShowsProcessed}/${tvShows.length} TV shows.`);
          this.progress.phase = 'idle';
          this.progress.isCalculating = false;
          this.isCalculating = false;
          this.shouldCancel = false;
          return { moviesProcessed, tvShowsProcessed };
        }

        try {
          await this.calculateAndSaveScore(
            tvShow.plexRatingKey,
            'tv',
            tvShow.tmdbId,
            tvShow.title,
            tvShow.year,
            watchContext
          );
          tvShowsProcessed++;
          this.progress.tvShowsProcessed = tvShowsProcessed;
          this.progress.current = moviesProcessed + tvShowsProcessed;

          // Log progress every 50 items
          if (tvShowsProcessed % 50 === 0) {
            logger.info(`Processed ${tvShowsProcessed}/${tvShows.length} TV shows...`);
          }
        } catch (error) {
          logger.error(`Failed to score TV show ${tvShow.plexRatingKey}:`, error);
          // Continue with next item
        }
      }

      logger.info(`Completed TV shows: ${tvShowsProcessed}/${tvShows.length} processed`);
      logger.info(`Score recalculation complete: ${moviesProcessed} movies, ${tvShowsProcessed} TV shows`);

      // Mark as complete (unless cancelled)
      if (!this.shouldCancel) {
        this.progress.phase = 'complete';
        await this.recordCompletedRun();
      }
      this.progress.isCalculating = false;
      this.shouldCancel = false; // Reset cancel flag

      return { moviesProcessed, tvShowsProcessed };
    } catch (error) {
      logger.error('Error during score recalculation:', error);
      this.progress.isCalculating = false;
      this.progress.phase = 'idle';
      this.shouldCancel = false; // Reset cancel flag
      return { moviesProcessed, tvShowsProcessed };
    } finally {
      this.isCalculating = false;
      // Reset progress after a short delay to allow UI to see completion
      setTimeout(() => {
        if (!this.isCalculating) {
          this.progress = {
            isCalculating: false,
            phase: 'idle',
            current: 0,
            total: 0,
            moviesProcessed: 0,
            moviesTotal: 0,
            tvShowsProcessed: 0,
            tvShowsTotal: 0
          };
        }
      }, 2000);
    }
  }

  /**
   * Calculate and save score for a single media item
   */
  private async calculateAndSaveScore(
    plexRatingKey: string,
    mediaType: 'movie' | 'tv',
    tmdbId: number | null,
    title: string,
    year: number | null,
    watchContext?: WatchAggregationContext
  ): Promise<void> {
    // Aggregate all data sources
    const mediaData = await mediaDataAggregationService.aggregateMediaData(plexRatingKey, mediaType, watchContext);
    if (!mediaData) {
      logger.warn(`No data aggregated for ${mediaType} ${plexRatingKey}, skipping`);
      return;
    }

    // Calculate score
    const result = await deletionScoringService.calculateScore(mediaData);

    // Save to database (including file size from aggregated data)
    await deletionScoringService.saveScore(
      mediaType,
      plexRatingKey,
      tmdbId,
      title,
      year,
      result,
      mediaData.fileSize
    );
  }

  /**
   * Recalculate scores for changed items only (incremental update)
   * This would be called when specific items change (e.g., watch status, new request)
   */
  public async recalculateChangedScores(
    plexRatingKeys: string[],
    mediaType: 'movie' | 'tv'
  ): Promise<number> {
    let processed = 0;

    for (const ratingKey of plexRatingKeys) {
      try {
        // Get base data to find TMDB ID, title, year
        const baseData = await mediaDataAggregationService['getPlexBaseData'](ratingKey, mediaType);
        if (!baseData) {
          continue;
        }

        await this.calculateAndSaveScore(
          ratingKey,
          mediaType,
          baseData.tmdbId,
          baseData.title,
          baseData.year
        );
        processed++;
      } catch (error) {
        logger.error(`Failed to recalculate score for ${ratingKey}:`, error);
        // Continue with next item
      }
    }

    return processed;
  }

  /**
   * Check if scoring is enabled in settings
   */
  private async isScoringEnabled(): Promise<boolean> {
    try {
      const setting = await settingsService.getSetting('deletion_scoring_enabled');
      return setting?.value === 'true';
    } catch (error) {
      logger.warn('Failed to check scoring enabled setting, defaulting to false:', error);
      return false;
    }
  }

  /**
   * Get scoring interval from settings (hours)
   */
  private async getScoringInterval(): Promise<number> {
    try {
      const setting = await settingsService.getSetting('deletion_scoring_interval_hours');
      return setting?.value ? parseInt(setting.value, 10) : 24; // Default: 24 hours
    } catch (error) {
      logger.warn('Failed to get scoring interval setting, defaulting to 24 hours:', error);
      return 24;
    }
  }
}

export default ScoringJobService.getInstance();
