import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import emailService from './emailService';
import { getPlexAvailabilityService } from '../../plex/services/plexAvailabilityService';
import { createAvailabilityCheckService } from '../../requests/services/availabilityCheckService';
import { createServiceLogger } from '../../../utils/logger';
import { syncTransferProgress, hasActiveTransfers } from '../../external-services/routes/putio';
import traktService from '../../movies/services/traktService';
import newsletterService from './newsletterService';
import { refreshRequestMetadata } from '../../requests/services/requestMetadataRefreshService';
import { nextTick } from '../../../shared/utils/nextTick';

const logger = createServiceLogger('Scheduler');

/**
 * SQL predicate selecting requests old enough to auto-archive.
 *
 * Age is measured from `available_at` — when the title actually landed on Plex —
 * not from `requested_at`. Using the request time meant that for a TV season
 * requested once up front, every later episode was already past the threshold
 * the moment it became available, and got archived on the next scheduler tick
 * (observed: 11, 17 and 47 minutes after becoming available). The archive window
 * is meant to be "N hours to watch it", which only makes sense from availability.
 *
 * `available_at` is best-effort — not every path that sets status='available'
 * stamps it — so legacy rows fall back to `requested_at` rather than becoming
 * permanently un-archivable.
 */
export function buildArchiveAgePredicate(archiveHours: number): string {
  return `COALESCE(available_at, requested_at) < NOW() - INTERVAL '${archiveHours} hours'`;
}

export class SchedulerService {
  private static instance: SchedulerService;
  private intervalId: NodeJS.Timeout | null = null;
  private transferSyncIntervalId: NodeJS.Timeout | null = null;
  private transferCheckIntervalId: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;
  private intervalMinutes: number | null = null;
  private timerArmedAt: number | null = null;
  private lastRunAt: number | null = null;

  private constructor() {
    // Services are already instantiated singletons
  }

  public static getInstance(): SchedulerService {
    if (!SchedulerService.instance) {
      SchedulerService.instance = new SchedulerService();
    }
    return SchedulerService.instance;
  }

  /**
   * Start the scheduler if enabled in settings
   */
  public async start(): Promise<void> {
    try {
      const isEnabled = await this.isSchedulerEnabled();
      if (!isEnabled) {
        logger.info('Scheduler is disabled in settings');
        return;
      }

      if (this.isRunning) {
        logger.info('Scheduler is already running');
        return;
      }

      const intervalMinutes = await this.getSchedulerInterval();
      await this.startWithSettings(true, intervalMinutes);
    } catch (error) {
      logger.error('Failed to start scheduler:', error);
    }
  }

  /**
   * Start the scheduler with explicit settings (bypasses database checks)
   */
  public async startWithSettings(enabled: boolean, intervalMinutes: number): Promise<void> {
    try {
      if (!enabled) {
        logger.info('Scheduler is disabled (explicit setting)');
        return;
      }

      if (this.isRunning) {
        logger.info('Scheduler is already running');
        return;
      }

      const intervalMs = intervalMinutes * 60 * 1000;

      logger.info(`Starting Plex status scheduler - checking every ${intervalMinutes} minutes`);

      // Run immediately on start
      this.checkAndUpdateStatuses();

      // Then run on interval
      this.intervalId = setInterval(() => {
        this.checkAndUpdateStatuses();
      }, intervalMs);

      // Start transfer progress syncing check (checks every 30 seconds if transfers are active)
      this.startTransferProgressCheck();

      this.isRunning = true;
      this.intervalMinutes = intervalMinutes;
      this.timerArmedAt = Date.now();
    } catch (error) {
      logger.error('Failed to start scheduler with explicit settings:', error);
    }
  }

  /**
   * Stop the scheduler
   */
  public stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.stopTransferProgressSyncing();
    this.stopTransferProgressCheck();
    this.isRunning = false;
    this.intervalMinutes = null;
    this.timerArmedAt = null;
    logger.info('Scheduler stopped');
  }

  /**
   * Make the running scheduler match the given settings: start it, stop it,
   * or re-arm it on a new interval. Starting runs a first pass immediately;
   * re-arming a running scheduler on a new interval does not.
   */
  public async applySettings(enabled: boolean, intervalMinutes: number): Promise<void> {
    if (!enabled) {
      if (this.isRunning) this.stop();
      return;
    }
    if (this.isRunning && this.intervalMinutes === intervalMinutes) return;
    if (this.isRunning && this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = setInterval(() => {
        this.checkAndUpdateStatuses();
      }, intervalMinutes * 60 * 1000);
      this.intervalMinutes = intervalMinutes;
      this.timerArmedAt = Date.now();
      logger.info(`Background jobs now run every ${intervalMinutes} minutes`);
      return;
    }
    await this.startWithSettings(true, intervalMinutes);
  }

  /** Re-read the stored settings and apply them. Called after Settings saves a scheduler key. */
  public async applyStoredSettings(): Promise<void> {
    try {
      const [enabled, minutes] = await Promise.all([this.isSchedulerEnabled(), this.getSchedulerInterval()]);
      await this.applySettings(enabled, minutes);
    } catch (error) {
      logger.error('Failed to apply scheduler settings:', error);
    }
  }

  /**
   * Restart the scheduler (useful when settings change)
   */
  public async restart(): Promise<void> {
    this.stop();
    await this.start();
  }

  /**
   * Check if scheduler is currently running
   */
  public getStatus(): { isRunning: boolean; runningIntervalMinutes: number | null; lastRunAt: string | null; nextRunAt: string | null } {
    return {
      isRunning: this.isRunning,
      runningIntervalMinutes: this.intervalMinutes,
      lastRunAt: this.lastRunAt ? new Date(this.lastRunAt).toISOString() : null,
      nextRunAt: nextTick(this.timerArmedAt, this.intervalMinutes),
    };
  }

  /**
   * Manually trigger a status check (public method)
   */
  public async triggerManualCheck(): Promise<void> {
    logger.info('Manual scheduler check triggered');
    await this.checkAndUpdateStatuses();
  }

  /**
   * Main function to check and update movie statuses
   */
  private async checkAndUpdateStatuses(): Promise<void> {
    try {
      logger.debug('Checking for movies to update...');

      // Refresh the TMDB/RT snapshots stored on requests FIRST, so anything
      // composed later in this tick — availability emails in particular — reads
      // repaired values rather than the frozen ones. Pure SQL against caches the
      // app already maintains: no external API calls, and a no-op once
      // converged. This is what stops the frozen-snapshot class of bug needing a
      // new one-shot backfill script each time it resurfaces.
      await refreshRequestMetadata(pool);

      // Use the new PlexAvailabilityService for comprehensive Plex checking
      const plexAvailabilityService = getPlexAvailabilityService();
      if (plexAvailabilityService) {
        await plexAvailabilityService.checkAllAvailability();
      } else {
        // Fallback to old method if service not initialized
        await this.checkPendingRequestsForAvailability();
      }

      // Then, check for movies to transition from 'acquiring' to 'available'
      await this.checkDownloadingRequests();

      // Then, check for movies to archive (available -> archived)
      await this.checkAvailableRequestsForArchiving();

      // Process pending emails
      await this.processPendingEmails();

      // Clean up old emails periodically (once per day)
      const now = new Date();
      if (now.getHours() === 2 && now.getMinutes() < 5) { // Run between 2:00-2:05 AM
        await emailService.cleanupOldEmails(30);
      }

      // Check NAS storage and take snapshots if needed
      await this.checkNASStorage();

      // Sync curated lists that are due for automatic sync
      await this.syncDueCuratedLists();

      // Check and send newsletter if due
      await this.checkAndSendNewsletter();

    } catch (error) {
      logger.error('Error during status check:', error);
    } finally {
      this.lastRunAt = Date.now();
    }
  }

  /**
   * Sync curated lists that are due for automatic sync based on their individual intervals
   */
  private async syncDueCuratedLists(): Promise<void> {
    try {
      const result = await traktService.syncDueLists();
      if (result.synced > 0 || result.errors > 0) {
        logger.info(`Curated list sync: ${result.synced} synced, ${result.errors} errors`);
      }
    } catch (error) {
      logger.error('Error syncing curated lists:', error);
    }
  }

  /**
   * Check and send newsletter if it's due based on schedule
   */
  private async checkAndSendNewsletter(): Promise<void> {
    try {
      const shouldSend = await newsletterService.shouldSendNewsletter();
      if (shouldSend) {
        logger.info('Newsletter is due, starting send...');
        const result = await newsletterService.sendNewsletter();
        logger.info(
          `Newsletter sent: ${result.successCount}/${result.recipientCount} successful`
        );
      }
    } catch (error) {
      logger.error('Error checking/sending newsletter:', error);
    }
  }

  /**
   * Start checking for active transfers periodically (every 30 seconds)
   * When active transfers are found, starts the 5-second sync interval
   */
  private startTransferProgressCheck(): void {
    // Clear any existing check interval
    if (this.transferCheckIntervalId) {
      clearInterval(this.transferCheckIntervalId);
    }

    // Check immediately on start
    this.checkAndStartTransferSync();

    // Then check every 30 seconds if we should start/stop syncing
    this.transferCheckIntervalId = setInterval(() => {
      this.checkAndStartTransferSync();
    }, 30000); // 30 seconds

    logger.debug('Started transfer progress check (every 30 seconds)');
  }

  /**
   * Stop checking for active transfers
   */
  private stopTransferProgressCheck(): void {
    if (this.transferCheckIntervalId) {
      clearInterval(this.transferCheckIntervalId);
      this.transferCheckIntervalId = null;
      logger.debug('Stopped transfer progress check');
    }
  }

  /**
   * Check if there are active transfers and start/stop syncing accordingly
   */
  private async checkAndStartTransferSync(): Promise<void> {
    try {
      const hasActive = await hasActiveTransfers();
      
      if (hasActive && !this.transferSyncIntervalId) {
        // Start syncing if there are active transfers and we're not already syncing
        logger.debug('Active transfers detected - starting 5-second sync interval');
        this.startTransferProgressSyncing();
      } else if (!hasActive && this.transferSyncIntervalId) {
        // Stop syncing if there are no active transfers
        logger.debug('No active transfers - stopping 5-second sync interval');
        this.stopTransferProgressSyncing();
      }
    } catch (error) {
      logger.error('Error checking for active transfers:', error);
    }
  }

  /**
   * Start transfer progress syncing (runs every 5 seconds)
   * Only called when active transfers are detected
   */
  private startTransferProgressSyncing(): void {
    // Clear any existing interval
    if (this.transferSyncIntervalId) {
      clearInterval(this.transferSyncIntervalId);
    }

    // Run immediately on start
    this.syncTransferProgress();

    // Then run every 5 seconds for real-time progress updates
    this.transferSyncIntervalId = setInterval(() => {
      this.syncTransferProgress();
    }, 5000); // 5 seconds

    logger.debug('Started transfer progress syncing (every 5 seconds)');
  }

  /**
   * Stop transfer progress syncing
   */
  private stopTransferProgressSyncing(): void {
    if (this.transferSyncIntervalId) {
      clearInterval(this.transferSyncIntervalId);
      this.transferSyncIntervalId = null;
      logger.debug('Stopped transfer progress syncing');
    }
  }

  /**
   * Sync transfer progress for active downloads (movies and episodes)
   * This runs more frequently than the main scheduler to provide real-time updates
   */
  private async syncTransferProgress(): Promise<void> {
    try {
      const result = await syncTransferProgress();
      
      // If no active transfers after sync, stop the interval
      if (result.activeCount === 0 && this.transferSyncIntervalId) {
        logger.debug('No active transfers after sync - stopping 5-second interval');
        this.stopTransferProgressSyncing();
      }
    } catch (error) {
      logger.error('Error syncing transfer progress:', error);
    }
  }

  /**
   * Check pending and wanted requests (both movies and TV shows) to see if they're already available on Plex
   */
  private async checkPendingRequestsForAvailability(): Promise<void> {
    try {
      const availabilityService = createAvailabilityCheckService(pool);
      await availabilityService.checkAndUpdateAllRequestsForStatuses(['pending', 'wanted'], 'Scheduler');
    } catch (error) {
      logger.error('Error checking pending requests for Plex availability:', error);
    }
  }

  /**
   * Check requests with 'acquiring' status (both movies and TV shows) and update to 'available' if found on Plex
   */
  private async checkDownloadingRequests(): Promise<void> {
    try {
      const availabilityService = createAvailabilityCheckService(pool);
      await availabilityService.checkAndUpdateAllRequestsForStatuses(['acquiring'], 'Scheduler');
    } catch (error) {
      logger.error('Error checking downloading requests:', error);
    }
  }

  /**
   * Check requests with 'available' status (both movies and TV shows) and archive them after configured time
   */
  private async checkAvailableRequestsForArchiving(): Promise<void> {
    try {
      // Get auto-archive setting
      const archiveHours = await this.getAutoArchiveHours();

      if (archiveHours <= 0) {
        logger.info('Auto-archiving is disabled (archiveHours <= 0)');
        return;
      }

      // Archive movie requests
      await this.archiveMovieRequests(archiveHours);

      // Archive TV show requests
      await this.archiveTVShowRequests(archiveHours);

    } catch (error) {
      logger.error('Error checking available requests for archiving:', error);
    }
  }

  /**
   * Archive available movie requests older than the specified hours
   */
  private async archiveMovieRequests(archiveHours: number): Promise<void> {
    // Find available movie requests that are older than the archive threshold
    const query = `
      SELECT id, title, requested_at
      FROM requests 
      WHERE status = 'available' 
        AND archived_at IS NULL
        AND ${buildArchiveAgePredicate(archiveHours)}
      ORDER BY requested_at ASC
    `;
    
    const result = await pool.query(query);
    const requestsToArchive = result.rows;

    if (requestsToArchive.length === 0) {
      return;
    }

    logger.info(`Found ${requestsToArchive.length} available movie requests ready for archiving`);

    // Archive the requests
    const archiveQuery = `
      UPDATE requests
      SET archived_at = NOW()
      WHERE status = 'available'
        AND archived_at IS NULL
        AND ${buildArchiveAgePredicate(archiveHours)}
    `;

    const archiveResult = await pool.query(archiveQuery);
    const archivedCount = archiveResult.rowCount || 0;

    if (archivedCount > 0) {
      logger.info(`Archived ${archivedCount} available movie requests (older than ${archiveHours} hours)`);

      // Log each archived request
      for (const request of requestsToArchive) {
        logger.debug(`Archived movie request ${request.id} (${request.title}) - requested at ${request.requested_at}`);
      }
    }
  }

  /**
   * Archive available TV show requests older than the specified hours
   */
  private async archiveTVShowRequests(archiveHours: number): Promise<void> {
    // Find available TV show episode requests that are older than the archive threshold
    const query = `
      SELECT r.id, tv.show_title, r.requested_at
      FROM requests r
      LEFT JOIN tv_shows tv ON r.show_id = tv.id
      WHERE r.content_type = 'episode'
        AND r.status = 'available' 
        AND r.archived_at IS NULL
        AND ${buildArchiveAgePredicate(archiveHours)}
      ORDER BY r.requested_at ASC
    `;
    
    const result = await pool.query(query);
    const requestsToArchive = result.rows;

    if (requestsToArchive.length === 0) {
      return;
    }

    logger.info(`Found ${requestsToArchive.length} available TV show episode requests ready for archiving`);

    // Archive the episode requests
    const archiveQuery = `
      UPDATE requests
      SET archived_at = NOW()
      WHERE content_type = 'episode'
        AND status = 'available'
        AND archived_at IS NULL
        AND ${buildArchiveAgePredicate(archiveHours)}
    `;

    const archiveResult = await pool.query(archiveQuery);
    const archivedCount = archiveResult.rowCount || 0;

    if (archivedCount > 0) {
      logger.info(`Archived ${archivedCount} available TV show episode requests (older than ${archiveHours} hours)`);

      // Log each archived request
      for (const request of requestsToArchive) {
        logger.debug(`Archived TV show episode request ${request.id} (${request.show_title}) - requested at ${request.requested_at}`);
      }
    }
  }

  /**
   * Process pending emails
   */
  private async processPendingEmails(): Promise<void> {
    try {
      if (await emailService.isConfigured()) {
        await emailService.processPendingEmails();
      }
    } catch (error) {
      logger.error('Error processing emails:', error);
    }
  }

  /**
   * Get auto-archive hours from settings
   */
  private async getAutoArchiveHours(): Promise<number> {
    try {
      const setting = await settingsService.getSetting('auto_archive_after_hours');
      const hours = parseInt(setting?.value || '24');
      return isNaN(hours) ? 24 : hours; // Default to 24 hours
    } catch (error) {
      logger.error('Error getting auto-archive hours setting:', error);
      return 24; // Default fallback
    }
  }

  /**
   * Check if scheduler is enabled in settings
   */
  private async isSchedulerEnabled(): Promise<boolean> {
    try {
      const setting = await settingsService.getSetting('plex_auto_detection');
      return setting?.value === 'true';
    } catch (error) {
      logger.error('Error checking scheduler enabled setting:', error);
      return false;
    }
  }

  /**
   * Check NAS storage and take snapshots if needed
   */
  private async checkNASStorage(): Promise<void> {
    try {
      const nasStorageService = (await import('./nasStorageService')).default;
      const isEnabled = await nasStorageService.isEnabled();

      if (!isEnabled) {
        return;
      }

      // Check if it's time for a snapshot
      const now = new Date();
      const lastSnapshot = await nasStorageService.getLastSnapshotTime();
      const checkIntervalHours = await nasStorageService.getCheckIntervalHours();
      const intervalMs = checkIntervalHours * 60 * 60 * 1000;

      if (!lastSnapshot || (now.getTime() - lastSnapshot.getTime()) >= intervalMs) {
        logger.info('Taking NAS storage snapshot...');
        await nasStorageService.takeSnapshot();
        await nasStorageService.cleanupOldSnapshots();
        logger.info('NAS storage snapshot completed');
      }
    } catch (error) {
      logger.error('Error checking NAS storage:', error);
    }
  }

  /**
   * Get scheduler interval from settings
   */
  private async getSchedulerInterval(): Promise<number> {
    try {
      const setting = await settingsService.getSetting('plex_detection_interval_minutes');
      const minutes = parseInt(setting?.value || '60');
      return isNaN(minutes) || minutes < 5 ? 60 : minutes; // Default to 60 minutes, minimum 5 minutes
    } catch (error) {
      logger.error('Error getting scheduler interval setting:', error);
      return 60; // Default fallback
    }
  }
}