import { Pool } from 'pg';
import plexSearchService from './plexSearchService';
import { resolveEpisodeAvailabilityByTmdbId } from './plexEpisodeSyncLookup';
import { createAvailabilityCheckService } from '../../requests/services/availabilityCheckService';
import { createServiceLogger } from '../../../utils/logger';

interface PlexAvailabilityResult {
  isAvailable: boolean;
  libraryKey?: string;
  /** Plex rating key of the matched item, when the lookup resolved one. Lets
   * callers persist the library reference alongside the availability flip. */
  ratingKey?: string;
  wasAvailable?: boolean;
  statusChanged: boolean;
  /** True when the probe never got an answer from Plex. `isAvailable` then
   * carries no information and must not be persisted or acted on. */
  probeFailed: boolean;
}

interface PlexAvailabilitySettings {
  enabled: boolean;
  intervalMinutes: number;
  batchSize: number;
  reverseCheckEnabled: boolean;
}

class PlexAvailabilityService {
  private pool: Pool;
  private checkInterval: NodeJS.Timeout | null = null;
  private isScheduled: boolean = false;
  private isCheckInProgress: boolean = false;
  private lastCheckTime: Date = new Date();
  private logger = createServiceLogger('PlexAvailability');

  // Track statistics for the last check
  private lastCheckStats = {
    transitionedToAvailable: 0,
    totalChecked: 0,
    checkType: 'scheduled' as 'scheduled' | 'manual' | 'startup',
    timestamp: new Date()
  };

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async start(): Promise<void> {
    const settings = await this.getSettings();
    if (settings.enabled) {
      await this.scheduleCheck(settings.intervalMinutes);
      this.isScheduled = true;
      this.logger.status(`Started with ${settings.intervalMinutes} minute interval`);
    } else {
      this.isScheduled = false;
      this.logger.info('Service is disabled');
    }
  }

  async stop(): Promise<void> {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
    this.isScheduled = false;
    this.logger.status('Stopped');
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  private async scheduleCheck(intervalMinutes: number): Promise<void> {
    // Clear any existing interval
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
    }

    // Run initial check in background (don't block startup sequence)
    this.checkAllAvailability().catch(error => {
      this.logger.error('Initial Plex availability check failed:', error);
    });

    // Schedule recurring checks
    const intervalMs = intervalMinutes * 60 * 1000;
    this.checkInterval = setInterval(async () => {
      await this.checkAllAvailability();
    }, intervalMs);
  }

  /**
   * Check both forward and reverse Plex availability
   * Forward: pending/wanted -> available
   * Reverse: available -> pending (when removed from Plex)
   */
  async checkAllAvailability(checkType: 'scheduled' | 'manual' | 'startup' = 'scheduled'): Promise<void> {
    if (this.isCheckInProgress) {
      this.logger.debug('Check already in progress, skipping');
      return;
    }

    this.isCheckInProgress = true;
    this.lastCheckTime = new Date();

    // Reset stats for this check
    let transitionedToAvailable = 0;
    let totalChecked = 0;

    try {
      this.logger.info('Starting comprehensive Plex availability check');

      // Phase 1: Check pending/wanted requests (forward checking)
      const forwardStats = await this.checkPendingRequestsForAvailability();
      transitionedToAvailable += forwardStats.transitioned;
      totalChecked += forwardStats.checked;

      // Phase 2: Check available requests to populate missing rating keys (synchronization)
      const syncStats = await this.checkAvailableRequestsForRatingKeys();
      totalChecked += syncStats.checked;

      // Phase 3: Check available requests for removal (reverse checking)
      const settings = await this.getSettings();
      if (settings.reverseCheckEnabled) {
        const reverseStats = await this.checkAvailableRequestsForRemoval();
        totalChecked += reverseStats.checked;
      }

      // Update last check stats
      this.lastCheckStats = {
        transitionedToAvailable,
        totalChecked,
        checkType,
        timestamp: new Date()
      };

      this.logger.success(
        `Comprehensive availability check completed: ${transitionedToAvailable} transitioned to available, ${totalChecked} total checked`
      );

    } catch (error) {
      this.logger.error('Error during availability check:', error);
    } finally {
      this.isCheckInProgress = false;
    }
  }

  /**
   * Check pending/wanted requests to see if they're now available on Plex (forward checking)
   */
  private async checkPendingRequestsForAvailability(): Promise<{ transitioned: number; checked: number }> {
    try {
      const settings = await this.getSettings();
      const cutoffTime = new Date(Date.now() - (settings.intervalMinutes * 60 * 1000));

      const query = `
        SELECT r.id, r.tmdb_id, r.title, r.year, r.status, r.user_id, r.content_type,
               r.season_number, r.episode_number, r.show_id, r.episode_air_date,
               tv.show_title, tv.first_air_date,
               u.username, u.email
        FROM requests r
        JOIN users u ON r.user_id = u.id
        LEFT JOIN tv_shows tv ON r.show_id = tv.id
        -- 'acquiring' is REQUIRED here. A request holds at 'acquiring' through
        -- the final mile (put.io -> local disk -> media share), and without
        -- this arm the scheduler stops checking it for Plex availability
        -- altogether. See backend CLAUDE.md, the availability-flip contract.
        WHERE (
            r.status IN ('pending', 'wanted', 'acquiring')
            OR (r.status = 'available' AND r.plex_available = false)
          )
          AND r.archived_at IS NULL
          AND (r.plex_last_checked IS NULL OR r.plex_last_checked < $1)
        ORDER BY r.plex_last_checked ASC NULLS FIRST
        LIMIT $2
      `;

      const result = await this.pool.query(query, [cutoffTime, settings.batchSize]);

      if (result.rows.length === 0) {
        this.logger.debug('No pending requests need Plex availability checking');
        return { transitioned: 0, checked: 0 };
      }

      this.logger.batch('Checking pending/wanted requests for Plex availability', result.rows.length);

      let transitionedCount = 0;
      let errorCount = 0;

      for (const request of result.rows) {
        try {
          const isEpisode = request.content_type === 'episode';

          // Read-only probes. Deliberately NOT checkMovieAvailability /
          // checkEpisodeAvailability: those persist `plex_available = true` as a
          // side effect, which would pre-stamp the row and defeat the atomic
          // guard in updateRequestToAvailable — silently suppressing the
          // notification for any request already sitting at status='available'
          // (the put.io "Downloaded" state). `checkMovieAvailability` stays in
          // use by the reverse-check phase only, which does want the persist.
          // One shape for both media types. The two probes return structurally
          // identical results, so assigning `probe` wholesale removes the
          // per-field copying that previously dropped `probeFailed` on the
          // episode branch — the episode twin of the movie notification loop.
          let probe: { isAvailable: boolean; ratingKey?: string; libraryKey?: string; probeFailed: boolean };

          if (isEpisode) {
            // Use == null (not falsy) so season 0 (TMDB "Specials") and
            // episode 0 are checked rather than skipped.
            if (!request.show_title || request.season_number == null || request.episode_number == null) {
              this.logger.serviceDebug('plex', `Skipping episode request ${request.id} - missing show info`);
              continue;
            }

            // Id-based sync-DB lookup: title-independent and read-only.
            probe = await resolveEpisodeAvailabilityByTmdbId(
              this.pool,
              request.tmdb_id,
              request.season_number,
              request.episode_number,
              request.episode_air_date
            );
          } else {
            probe = await plexSearchService.getMovieAvailabilityWithRatingKey(request.title, request.year, request.tmdb_id);
          }

          const { isAvailable, ratingKey, libraryKey, probeFailed } = probe;

          if (isAvailable) {
            // The single guarded flip — same entry point as the webhook, the TV
            // reconciler, the bulk sweep and the manual check. Whichever
            // detector gets there first wins; the others' guarded UPDATE
            // no-ops, so the requester is notified exactly once.
            await createAvailabilityCheckService(this.pool).updateRequestToAvailable(
              isEpisode
                ? { ...request, id: String(request.id), title: request.show_title || request.title, content_type: 'episode' as const }
                : { ...request, id: String(request.id), content_type: 'movie' as const },
              'Scheduler',
              { plexMovieKey: ratingKey, plexLibraryKey: libraryKey }
            );
            // Advance plex_last_checked without touching plex_available or the
            // keys (updatePlexAvailability would clobber what the guarded flip
            // just wrote). The old pre-stamp used to do this; without it the
            // freshly-flipped row still looks stale to the reverse-check phase
            // later in this same sweep, which would re-probe it live and — on a
            // transient probe failure — flip it back to 'wanted' and re-notify
            // on the next cycle.
            await this.pool.query(
              'UPDATE requests SET plex_last_checked = CURRENT_TIMESTAMP WHERE id = $1',
              [request.id]
            );
            await this.logAvailabilityChange(request.id, false, true, libraryKey || null, undefined);
            transitionedCount++;
          } else if (probeFailed) {
            // We never got an answer (Plex unreachable, breaker open, library
            // list unavailable). Advance plex_last_checked so the batch still
            // paces, but do NOT record a negative: `plex_available = false` is
            // read elsewhere as "not on Plex", and on a row sitting at
            // status='available' that write re-arms the notification guard.
            await this.pool.query(
              'UPDATE requests SET plex_last_checked = CURRENT_TIMESTAMP WHERE id = $1',
              [request.id]
            );
            this.logger.warn(
              `Could not reach Plex to check "${request.title}" (request ${request.id}) — leaving availability unchanged`
            );
          } else {
            // Persist the negative result — this is also what advances
            // plex_last_checked, which paces the forward-check batch query.
            await this.updatePlexAvailability(request.id, false, libraryKey, ratingKey);
          }

        } catch (error) {
          this.logger.error(`Error checking pending request ${request.id}:`, error);
          errorCount++;
        }

        // Rate limiting — only the movie path may issue a live Plex call.
        // Episode availability is an O(1) sync-DB lookup (no external API), so
        // a per-request sleep would be pure wasted latency.
        if (request.content_type !== 'episode') {
          await this.sleep(1000);
        }
      }

      const summary = [`checked ${result.rows.length} requests`];
      if (transitionedCount > 0) summary.push(`${transitionedCount} transitioned to available`);
      if (errorCount > 0) summary.push(`${errorCount} errors`);

      this.logger.batch('Pending requests check completed', result.rows.length, summary.join(', '));

      return { transitioned: transitionedCount, checked: result.rows.length };

    } catch (error) {
      this.logger.error('Error in forward Plex checking:', error);
      return { transitioned: 0, checked: 0 };
    }
  }

  /**
   * Check available requests to see if they're still on Plex (reverse checking)
   */
  private async checkAvailableRequestsForRemoval(): Promise<{ transitioned: number; checked: number }> {
    try {
      // NOTE the `plex_available = true` filter below. Without it this phase
      // also picked up put.io-"Downloaded" rows (status='available' but
      // plex_available=false) and ran them through checkMovieAvailability, whose
      // updatePlexAvailability side effect stamps plex_available=true *without*
      // notifying — permanently no-opping the atomic guard so no other detector
      // could ever announce them. Semantically it's also required: you cannot
      // detect "removed from Plex" for a row never confirmed on Plex.
      const settings = await this.getSettings();
      const cutoffTime = new Date(Date.now() - (settings.intervalMinutes * 60 * 1000));

      const query = `
        SELECT r.id, r.tmdb_id, r.title, r.year, r.status, r.user_id, r.content_type,
               u.username, u.email, r.plex_available
        FROM requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.status = 'available'
          AND r.plex_available = true
          AND r.archived_at IS NULL
          AND (r.content_type IS NULL OR r.content_type = 'movie')
          AND (r.plex_last_checked IS NULL OR r.plex_last_checked < $1)
        ORDER BY r.plex_last_checked ASC NULLS FIRST
        LIMIT $2
      `;

      const result = await this.pool.query(query, [cutoffTime, Math.floor(settings.batchSize / 2)]);

      if (result.rows.length === 0) {
        this.logger.debug('No available requests need reverse Plex checking');
        return { transitioned: 0, checked: 0 };
      }

      this.logger.info(`Checking ${result.rows.length} available requests for Plex removal`);
      
      let transitionedCount = 0;

      for (const request of result.rows) {
        try {
          const availabilityResult = await this.checkMovieAvailability(
            request.id,
            request.title,
            request.year,
            request.plex_available === true,
            request.tmdb_id
          );

          if (availabilityResult.probeFailed) {
            // "Removed from Plex" is an inference from a negative answer. When
            // the probe never got one — Plex down, breaker open — the inference
            // is invalid, and acting on it would demote every available movie
            // in the batch and re-notify their requesters once Plex returned.
            this.logger.warn(
              `Reverse check could not reach Plex for "${request.title}" (request ${request.id}) — leaving it available`
            );
            continue;
          }

          if (availabilityResult.statusChanged && !availabilityResult.isAvailable) {
            // Transition from available to wanted (movie removed from Plex)
            await this.transitionToWanted(request);
            transitionedCount++;
          }

        } catch (error) {
          this.logger.error(`Error checking available request ${request.id}:`, error);
        }

        // Rate limiting
        await this.sleep(1000);
      }

      if (transitionedCount > 0) {
        this.logger.info(`Transitioned ${transitionedCount} requests from available to wanted (removed from Plex)`);
      }

      return { transitioned: 0, checked: result.rows.length }; // transitioned not counted for reverse checks

    } catch (error) {
      this.logger.error('Error in reverse Plex checking:', error);
      return { transitioned: 0, checked: 0 };
    }
  }

  /**
   * Check available requests to populate missing rating keys (synchronization)
   */
  private async checkAvailableRequestsForRatingKeys(): Promise<{ transitioned: number; checked: number }> {
    try {
      const settings = await this.getSettings();
      const cutoffTime = new Date(Date.now() - (settings.intervalMinutes * 60 * 1000));

      // `archived_at IS NULL` + the `plex_last_checked` cutoff keep this phase
      // from re-probing the same rows on every single tick. Without them an
      // unresolvable row was re-selected hourly forever — including after it
      // had been archived.
      const query = `
        SELECT r.id, r.tmdb_id, r.title, r.year, r.status, r.user_id, r.content_type,
               u.username, u.email, r.plex_available, r.plex_movie_key
        FROM requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.status = 'available'
          AND r.plex_available = true
          AND r.plex_movie_key IS NULL
          AND r.archived_at IS NULL
          AND (r.content_type IS NULL OR r.content_type = 'movie')
          AND (r.plex_last_checked IS NULL OR r.plex_last_checked < $1)
        ORDER BY r.plex_detected_at DESC NULLS LAST
        LIMIT $2
      `;

      const result = await this.pool.query(query, [cutoffTime, settings.batchSize]);

      if (result.rows.length === 0) {
        this.logger.debug('No available requests need rating key synchronization');
        return { transitioned: 0, checked: 0 };
      }

      this.logger.info(`Synchronizing rating keys for ${result.rows.length} available requests`);

      let syncedCount = 0;

      for (const request of result.rows) {
        try {
          // Read-only probe. Deliberately NOT `checkMovieAvailability`, whose
          // `updatePlexAvailability` side effect persists the probe result
          // unconditionally. This phase's job is to POPULATE a missing rating
          // key on a row already confirmed available — a lookup miss here is a
          // failure to resolve, never evidence the movie left Plex. Writing
          // `plex_available = false` on a miss is exactly what re-armed
          // `updateRequestToAvailable`'s atomic guard every hour and re-notified
          // the requester (see this file's header note and CLAUDE.md's
          // availability-flip contract). Removal detection belongs to the
          // reverse-check phase, which transitions status deliberately.
          const probe = await plexSearchService.getMovieAvailabilityWithRatingKey(
            request.title,
            request.year,
            request.tmdb_id
          );

          if (probe.isAvailable) {
            await this.updatePlexAvailability(request.id, true, probe.libraryKey, probe.ratingKey);
            syncedCount++;
            this.logger.debug(`Synced rating key for "${request.title}"`);
          } else {
            // Advance `plex_last_checked` only — leave status, plex_available
            // and the keys untouched so the row stays stable until the
            // reverse-check phase makes a deliberate call about it.
            await this.pool.query(
              'UPDATE requests SET plex_last_checked = CURRENT_TIMESTAMP WHERE id = $1',
              [request.id]
            );
            this.logger.warn(
              `Could not resolve a Plex rating key for "${request.title}" (tmdb ${request.tmdb_id}) — leaving availability unchanged`
            );
          }

        } catch (error) {
          this.logger.error(`Error syncing rating key for request ${request.id}:`, error);
        }

        // Rate limiting
        await this.sleep(1000);
      }

      if (syncedCount > 0) {
        this.logger.info(`Successfully synced ${syncedCount} rating keys`);
      }

      return { transitioned: 0, checked: result.rows.length }; // Sync doesn't count as transitions

    } catch (error) {
      this.logger.error('Error in rating key synchronization:', error);
      return { transitioned: 0, checked: 0 };
    }
  }

  /**
   * Check if a specific movie is available on Plex
   */
  private async checkMovieAvailability(
    requestId: number,
    title: string,
    year: number,
    wasAvailable: boolean,
    tmdbId?: number
  ): Promise<PlexAvailabilityResult> {
    try {
      const availabilityResult = await plexSearchService.getMovieAvailabilityWithRatingKey(title, year, tmdbId);
      const isCurrentlyAvailable = availabilityResult.isAvailable;

      if (availabilityResult.probeFailed) {
        // No answer — advance the pacing column only. Persisting the
        // placeholder `false` here is what let a Plex outage look like a
        // library-wide removal. `statusChanged: false` keeps every caller from
        // acting on it.
        await this.pool.query(
          'UPDATE requests SET plex_last_checked = CURRENT_TIMESTAMP WHERE id = $1',
          [requestId]
        );
        return { isAvailable: false, wasAvailable, statusChanged: false, probeFailed: true };
      }

      const statusChanged = wasAvailable !== isCurrentlyAvailable;

      // Update the database with the check results, including rating key
      await this.updatePlexAvailability(requestId, isCurrentlyAvailable, availabilityResult.libraryKey, availabilityResult.ratingKey);

      // Log the check
      if (statusChanged) {
        await this.logAvailabilityChange(
          requestId,
          wasAvailable,
          isCurrentlyAvailable,
          availabilityResult.libraryKey || null,
          undefined
        );
      }

      return {
        isAvailable: isCurrentlyAvailable,
        libraryKey: availabilityResult.libraryKey,
        ratingKey: availabilityResult.ratingKey,
        wasAvailable,
        statusChanged,
        probeFailed: false
      };

    } catch (error) {
      this.logger.error(`Error checking Plex availability for "${title}":`, error);

      // Log the error
      await this.logAvailabilityChange(
        requestId,
        wasAvailable,
        wasAvailable, // Keep previous state on error
        null,
        error instanceof Error ? error.message : 'Unknown error'
      );

      // Return no change on error — and flag it as a failed probe so callers
      // don't read the echoed-back state as a fresh answer.
      return {
        isAvailable: wasAvailable,
        wasAvailable,
        statusChanged: false,
        probeFailed: true
      };
    }
  }

  // NOTE: the former `transitionToAvailable` lived here. It was a second,
  // divergent implementation of the flip-to-available contract (no SSE
  // broadcast, no follower fan-out, push gated on the user having an email).
  // The forward-check now calls AvailabilityCheckService.updateRequestToAvailable
  // directly, so that method is the single authoritative entry point for every
  // detector. Do not reintroduce a local copy.

  /**
   * Transition a request from available to wanted (movie removed from Plex)
   */
  private async transitionToWanted(request: { id: number; title: string; year?: number; tmdb_id: number; user_id: number; status: string; email?: string; username?: string }): Promise<void> {
    try {
      // Update status to wanted (not pending, as it was previously approved)
      await this.pool.query(
        'UPDATE requests SET status = $1 WHERE id = $2',
        ['wanted', request.id]
      );

      this.logger.warn(`Transitioned request ${request.id} ("${request.title}") from 'available' to 'wanted' (removed from Plex)`);

      // Send notification to admins about the removal
      try {
        const adminUsers = await this.pool.query('SELECT id, email, username FROM users WHERE is_admin = true AND email IS NOT NULL');

        if (adminUsers.rows.length > 0) {
          // Send admin notification about movie removal (you might want to create a specific email template for this)
          this.logger.info(`Admin notification: "${request.title}" was removed from Plex and set back to wanted`);
        }

      } catch (notificationError) {
        this.logger.error(`Failed to send admin removal notifications for "${request.title}":`, notificationError);
      }

    } catch (error) {
      this.logger.error(`Error transitioning to wanted for request ${request.id}:`, error);
    }
  }

  /**
   * Manual check for a specific request
   */
  /**
   * Check if any movie is available in Plex (for movies without requests)
   */
  async checkMovieInPlex(title: string, year?: number, tmdbId?: number): Promise<{ found: boolean; libraryKey?: string }> {
    try {
      const found = await plexSearchService.isMovieAvailable(title, year || 0, tmdbId);
      return { found, libraryKey: undefined }; // Library key not available for direct checks
    } catch (error) {
      this.logger.error(`Error checking "${title}" in Plex:`, error);
      return { found: false };
    }
  }

  async manualCheck(requestId: number): Promise<PlexAvailabilityResult> {
    this.logger.info(`Starting manual Plex check for request ${requestId}`);

    try {
      const query = `
        SELECT r.id, r.title, r.year, r.status, r.plex_available, r.tmdb_id, r.content_type
        FROM requests r
        WHERE r.id = $1
      `;

      const result = await this.pool.query(query, [requestId]);

      if (result.rows.length === 0) {
        throw new Error('Request not found');
      }

      const request = result.rows[0];
      const wasAvailable = request.plex_available === true;
      const isMovieRequest = !request.content_type || request.content_type === 'movie';

      // Read-only live probe. Deliberately NOT `checkMovieAvailability`, which
      // persists `plex_available = true` as a side effect — doing that here
      // would pre-stamp the row and defeat `updateRequestToAvailable`'s atomic
      // guard (it keys off `plex_available`), silently suppressing the very
      // notification this manual refresh exists to send.
      const probe = await plexSearchService.getMovieAvailabilityWithRatingKey(request.title, request.year, request.tmdb_id);
      const isAvailable = probe.isAvailable;
      const statusChanged = wasAvailable !== isAvailable;

      // A genuine transition to notify: found on Plex, it's a movie request, and
      // the row isn't already fully available-on-Plex. Route through the single
      // guarded flip so status, keys, SSE, email + push all happen atomically
      // and exactly once even under concurrent detectors.
      const needsTransition = isAvailable && isMovieRequest && (!wasAvailable || request.status !== 'available');

      if (needsTransition) {
        await createAvailabilityCheckService(this.pool).updateRequestToAvailable(
          { ...request, id: request.id.toString(), content_type: 'movie' as const },
          'Manual Plex Check',
          { plexMovieKey: probe.ratingKey, plexLibraryKey: probe.libraryKey }
        );
      } else if (isMovieRequest && probe.probeFailed) {
        // An admin hitting refresh while Plex is unreachable must not demote a
        // row that is fine. Persisting this `false` would clear plex_available,
        // re-arm the notification guard, and have the next scheduler tick
        // re-flip and re-notify the requester.
        this.logger.warn(
          `Manual check for request ${requestId} ("${request.title}") could not reach Plex — leaving availability unchanged`
        );
      } else if (isMovieRequest) {
        // No notify-worthy transition (already available, or not found).
        // Persist the probe result + `plex_last_checked` and log the change for
        // the audit trail, mirroring the non-transition behaviour of
        // `checkMovieAvailability` without its unconditional flip.
        await this.updatePlexAvailability(request.id, isAvailable, probe.libraryKey, probe.ratingKey);
        if (statusChanged) {
          await this.logAvailabilityChange(request.id, wasAvailable, isAvailable, probe.libraryKey || null, undefined);
        }
      } else {
        // Episode request: the probe above is a movie-title search, so its
        // result says nothing about this episode. Persisting it would stamp
        // plex_available (and a movie's rating keys) onto a TV row — which
        // would then permanently no-op the atomic guard and silence the
        // episode's real availability notification. Write nothing.
        this.logger.warn(
          `Manual check for request ${requestId} is content_type='${request.content_type}'; skipping availability transition and persistence (movie-only check)`
        );
      }

      const availabilityResult: PlexAvailabilityResult = {
        isAvailable,
        libraryKey: probe.libraryKey,
        ratingKey: probe.ratingKey,
        wasAvailable,
        // A failed probe reports no change, so the admin UI shows the row as it
        // was rather than announcing a removal that didn't happen.
        statusChanged: probe.probeFailed ? false : statusChanged,
        probeFailed: probe.probeFailed,
      };

      this.logger.info(`Manual check completed for request ${requestId}:`, availabilityResult);

      return availabilityResult;

    } catch (error) {
      this.logger.error(`Manual check failed for request ${requestId}:`, error);
      throw error;
    }
  }

  /**
   * Update Plex availability data in database
   */
  private async updatePlexAvailability(
    requestId: number,
    isAvailable: boolean,
    libraryKey: string | null | undefined,
    ratingKey?: string
  ): Promise<void> {
    // COALESCE, not a bare assignment: a probe that resolved nothing passes
    // undefined for both keys, and overwriting good keys with NULL used to make
    // the row permanently eligible for the rating-key sync phase — the other
    // half of the hourly re-notification loop.
    const query = `
      UPDATE requests
      SET
        plex_available = $1,
        plex_library_key = COALESCE($2, plex_library_key),
        plex_movie_key = COALESCE($3, plex_movie_key),
        plex_last_checked = CURRENT_TIMESTAMP
      WHERE id = $4
    `;

    await this.pool.query(query, [isAvailable, libraryKey || null, ratingKey || null, requestId]);
  }

  /**
   * Log availability changes for audit trail
   */
  private async logAvailabilityChange(
    requestId: number,
    wasAvailable: boolean,
    isAvailable: boolean,
    libraryKey: string | null,
    errorMessage?: string
  ): Promise<void> {
    const query = `
      INSERT INTO plex_availability_logs 
      (request_id, plex_available_before, plex_available_after, library_key, error_message)
      VALUES ($1, $2, $3, $4, $5)
    `;

    await this.pool.query(query, [
      requestId,
      wasAvailable,
      isAvailable,
      libraryKey,
      errorMessage || null
    ]);
  }

  /**
   * Get service settings
   */
  private async getSettings(): Promise<PlexAvailabilitySettings> {
    const query = `
      SELECT key, value
      FROM settings
      WHERE key IN (
        'plex_auto_detection',
        'plex_detection_interval_minutes',
        'plex_availability_batch_size',
        'plex_reverse_check_enabled'
      )
    `;

    const result = await this.pool.query(query);
    const settings = result.rows.reduce((acc, row) => {
      acc[row.key] = row.value;
      return acc;
    }, {} as Record<string, string>);

    return {
      enabled: settings.plex_auto_detection === 'true',
      intervalMinutes: Math.max(15, parseInt(settings.plex_detection_interval_minutes || '60', 10)),
      batchSize: parseInt(settings.plex_availability_batch_size || '20', 10),
      reverseCheckEnabled: settings.plex_reverse_check_enabled !== 'false' // Default to true
    };
  }

  /**
   * Update service settings
   */
  async updateSettings(settings: Partial<PlexAvailabilitySettings>): Promise<void> {
    const updates = [];
    const values = [];
    let paramCount = 1;

    if (settings.enabled !== undefined) {
      updates.push(`('plex_auto_detection', $${paramCount++}, 'Enable automatic Plex status checking for requests')`);
      values.push(settings.enabled.toString());
    }

    if (settings.intervalMinutes !== undefined) {
      const minutes = Math.max(15, settings.intervalMinutes);
      updates.push(`('plex_detection_interval_minutes', $${paramCount++}, 'Interval in minutes between Plex availability checks')`);
      values.push(minutes.toString());
    }

    if (settings.batchSize !== undefined) {
      updates.push(`('plex_availability_batch_size', $${paramCount++}, 'Number of movies to check per batch')`);
      values.push(settings.batchSize.toString());
    }

    if (settings.reverseCheckEnabled !== undefined) {
      updates.push(`('plex_reverse_check_enabled', $${paramCount++}, 'Enable checking if available movies are removed from Plex')`);
      values.push(settings.reverseCheckEnabled.toString());
    }

    if (updates.length > 0) {
      const query = `
        INSERT INTO settings (key, value, description)
        VALUES ${updates.join(', ')}
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
      `;
      
      await this.pool.query(query, values);
      
      // Restart the service with new settings
      await this.restart();
    }
  }

  /**
   * Get service status
   */
  async getStatus(): Promise<{
    enabled: boolean;
    running: boolean;
    lastCheckTime: Date;
    intervalMinutes: number;
    batchSize: number;
    reverseCheckEnabled: boolean;
  }> {
    const settings = await this.getSettings();
    return {
      enabled: settings.enabled,
      running: this.isScheduled,
      lastCheckTime: this.lastCheckTime,
      intervalMinutes: settings.intervalMinutes,
      batchSize: settings.batchSize,
      reverseCheckEnabled: settings.reverseCheckEnabled
    };
  }

  /**
   * Get last check statistics for API polling
   */
  getLastCheckStats(): {
    lastCheckTime: string;
    isRunning: boolean;
    transitionedToAvailable: number;
    totalChecked: number;
    checkType: 'scheduled' | 'manual' | 'startup';
  } {
    return {
      lastCheckTime: this.lastCheckStats.timestamp.toISOString(),
      isRunning: this.isCheckInProgress,
      transitionedToAvailable: this.lastCheckStats.transitionedToAvailable,
      totalChecked: this.lastCheckStats.totalChecked,
      checkType: this.lastCheckStats.checkType
    };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Singleton instance
let instance: PlexAvailabilityService | null = null;

const moduleLogger = createServiceLogger('PlexAvailability');

export function initializePlexAvailabilityService(pool: Pool): PlexAvailabilityService {
  if (!instance) {
    moduleLogger.info('Creating PlexAvailabilityService singleton...');
    instance = new PlexAvailabilityService(pool);
    moduleLogger.info('PlexAvailabilityService singleton created successfully');
  }
  return instance;
}

export function getPlexAvailabilityService(): PlexAvailabilityService | null {
  if (!instance) {
    moduleLogger.error('getPlexAvailabilityService() called but instance is null - initializePlexAvailabilityService was never called or constructor threw');
  }
  return instance;
}

export default PlexAvailabilityService;