import { createServiceLogger } from '../../../utils/logger';
import settingsService from '../../admin/services/settingsService';
import mediaDataAggregationService, { WatchAggregationContext } from './mediaDataAggregationService';
import deletionScoringService from './deletionScoringService';
import { pool } from '../../../shared/database/db';

const logger = createServiceLogger('ScoringJob');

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
  public async start(): Promise<void> {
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
      await this.startWithSettings(true, intervalHours);
    } catch (error) {
      logger.error('Failed to start scoring job:', error);
    }
  }

  /**
   * Get the timestamp of the most recent full score calculation
   * Uses MIN(last_calculated) to detect if a full recalculation completed.
   * If MIN is recent, all items were recalculated. If only MAX is recent,
   * it indicates a partial/cancelled recalculation.
   */
  private async getLastCalculationTime(): Promise<Date | null> {
    try {
      const result = await pool.query(`
        SELECT 
          MIN(last_calculated) as oldest_calculated,
          MAX(last_calculated) as newest_calculated,
          COUNT(*) as total_items
        FROM media_deletion_scores
      `);
      
      if (!result.rows[0] || result.rows[0].total_items === '0' || parseInt(result.rows[0].total_items, 10) === 0) {
        return null;
      }

      const oldestCalculated = result.rows[0].oldest_calculated;
      const newestCalculated = result.rows[0].newest_calculated;

      // If no items exist, no calculation has been done
      if (!oldestCalculated) {
        return null;
      }

      // Check if MIN and MAX are close together (within 1 hour)
      // This indicates a full recalculation completed
      const oldestTime = new Date(oldestCalculated).getTime();
      const newestTime = new Date(newestCalculated).getTime();
      const timeDiffHours = (newestTime - oldestTime) / (1000 * 60 * 60);

      // If the oldest and newest calculations are within 1 hour, it's likely a full recalculation
      // Use the oldest (minimum) timestamp as the completion time
      if (timeDiffHours <= 1) {
        return new Date(oldestCalculated);
      }

      // If there's a large gap, it means only some items were recalculated recently
      // (partial/cancelled recalculation). Return null to trigger a full recalculation.
      logger.warn(
        `Detected partial recalculation: oldest=${oldestCalculated}, newest=${newestCalculated}, ` +
        `gap=${timeDiffHours.toFixed(1)} hours. Will trigger full recalculation.`
      );
      return null;
    } catch (error) {
      logger.warn('Failed to get last calculation time:', error);
      return null;
    }
  }

  /**
   * Check if enough time has passed since the last calculation
   */
  private async shouldRunOnStartup(intervalHours: number): Promise<boolean> {
    const lastCalculation = await this.getLastCalculationTime();
    
    if (!lastCalculation) {
      // No previous calculation, should run
      logger.info('No previous score calculation found, will run on startup');
      return true;
    }

    const now = new Date();
    const hoursSinceLastCalculation = (now.getTime() - lastCalculation.getTime()) / (1000 * 60 * 60);
    
    if (hoursSinceLastCalculation >= intervalHours) {
      logger.info(
        `Last calculation was ${hoursSinceLastCalculation.toFixed(1)} hours ago ` +
        `(threshold: ${intervalHours} hours), will run on startup`
      );
      return true;
    } else {
      logger.info(
        `Last calculation was ${hoursSinceLastCalculation.toFixed(1)} hours ago ` +
        `(threshold: ${intervalHours} hours), skipping startup run`
      );
      return false;
    }
  }

  /**
   * Start with explicit settings (bypasses database checks)
   */
  public async startWithSettings(enabled: boolean, intervalHours: number): Promise<void> {
    try {
      if (!enabled) {
        logger.info('Scoring job is disabled (explicit setting)');
        return;
      }

      if (this.isRunning) {
        logger.info('Scoring job is already running');
        return;
      }

      const intervalMs = intervalHours * 60 * 60 * 1000;

      logger.info(`Starting deletion scoring job - recalculating every ${intervalHours} hours`);

      // Check if we should run on startup based on last calculation time
      const shouldRun = await this.shouldRunOnStartup(intervalHours);

      // Arm the interval BEFORE kicking off the startup pass. The original code
      // awaited the startup recalculation here, with the comment "Await to
      // prevent race condition with interval setup" — ordering the setup first
      // addresses that concern without making the caller wait.
      //
      // Waiting mattered because `index.ts` does `await scoringJobService.start()`
      // partway through boot, so this await serialized the whole remaining
      // startup behind a full-library walk (measured: 4m44s for 1727 movies + 89
      // shows). Boot therefore never reached `pushNotificationService.initialize()`
      // or `apnsService.initialize()` for nearly five minutes — while the
      // availability scheduler, started earlier, was already emitting
      // notifications that silently lost both push channels. Never re-await this.
      this.intervalId = setInterval(() => {
        this.recalculateAllScores();
      }, intervalMs);

      this.isRunning = true;

      if (shouldRun) {
        // Detached on purpose: it reports progress via `getProgress()` and logs
        // its own failures, and nothing in boot depends on its result.
        void this.recalculateAllScores().catch((error) => {
          logger.error('Startup score recalculation failed:', error);
        });
      }
    } catch (error) {
      logger.error('Failed to start scoring job with explicit settings:', error);
    }
  }

  /**
   * Stop the scoring job
   */
  public stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.isRunning = false;
    logger.info('Scoring job stopped');
  }

  /**
   * Restart the scoring job (useful when settings change)
   */
  public async restart(): Promise<void> {
    this.stop();
    await this.start();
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
