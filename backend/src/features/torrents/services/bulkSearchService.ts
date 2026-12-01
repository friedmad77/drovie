import { createServiceLogger } from '../../../utils/logger';
import { logBatchedErrors } from '../../../utils/sentryLogger';
import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import emailService from '../../admin/services/emailService';
import pushNotificationService from '../../external-services/services/pushNotificationService';
import bulkOperationRepository from './bulkOperationRepository';
import progressBroadcaster from './progressBroadcaster';
import torrentSearchService, { TorrentResult, SelectedTorrent, RequestItem } from './torrentSearchService';
import tvShowGroupingService from './tvShowGroupingService';

const logger = createServiceLogger('BulkSearch');

/**
 * Bulk operation status and results
 */
export interface BulkOperation {
  id: string;
  status: 'initializing' | 'searching' | 'review' | 'executing' | 'completed' | 'failed' | 'cancelled';
  created_at: Date;
  created_by: number;
  total_requests: number;
  processed_requests: number;
  successful_transfers: number;
  failed_transfers: number;
  results: Record<string, unknown>;
  tv_groupings: Record<string, unknown>;
  duplicate_check_results: Record<string, unknown>;
  completed_transfer_ids: string[];
  execution_log: Array<{
    timestamp: Date;
    level: 'info' | 'warn' | 'error';
    message: string;
    details?: unknown;
  }>;
  stats: {
    search_duration_ms?: number;
    average_score?: number;
    duplicates_found?: number;
    no_results_count?: number;
    tv_season_packs?: number;
    tv_individual_episodes?: number;
    movies?: number;
    total_size_bytes?: number;
  };
}

/**
 * Bulk Search Service
 *
 * Orchestrates bulk torrent searching for multiple movie and TV requests.
 * Delegates responsibilities to specialized services:
 * - bulkOperationRepository: Database operations
 * - progressBroadcaster: SSE progress events
 * - torrentSearchService: Jackett API and torrent selection
 * - tvShowGroupingService: TV season pack logic
 */
class BulkSearchService {
  private searchQueue: RequestItem[] = [];

  /**
   * Start a new bulk search operation
   */
  async initiateBulkSearch(userId: number, requestIds?: number[]): Promise<string> {
    try {
      logger.info(`Initiating bulk search for user ${userId}`);

      // Create operation record
      const operationId = await bulkOperationRepository.createOperation(userId);

      // Fetch requests to process
      const requests = await bulkOperationRepository.fetchRequests(requestIds);
      const movieCount = requests.filter(r => r.type === 'movie').length;
      const episodeCount = requests.filter(r => r.type === 'episode').length;
      logger.info(`Found ${requests.length} requests to process (${movieCount} movies, ${episodeCount} episodes)`);

      // Initialize results object with pending entries for all requests
      const initialResults: Record<string, unknown> = {};
      requests.forEach(request => {
        initialResults[`request_${request.id}`] = {
          request_info: {
            title: request.title,
            year: request.year,
            tmdb_id: request.tmdb_id,
            type: request.type,
            // TV-specific fields
            show_name: request.show_name,
            season_number: request.season_number,
            episode_number: request.episode_number,
            episode_title: request.episode_title
          },
          torrents_found: [],
          all_scored_torrents: null,
          selected_torrent: null,
          status: 'pending',
          message: 'Waiting to search...'
        };
      });

      // Update operation with request count and initial results
      await bulkOperationRepository.updateOperation(operationId, {
        total_requests: requests.length,
        status: 'searching',
        results: initialResults
      });

      // Detect TV show groupings
      const tvGroupings = await tvShowGroupingService.detectTVShowGroupings(requests);

      // Search for season packs for groupings that need them
      const tvGroupingsWithPacks = await tvShowGroupingService.processSeasonPacksForGroupings(tvGroupings);

      await bulkOperationRepository.updateOperation(operationId, {
        tv_groupings: tvGroupingsWithPacks
      });

      // Add requests to queue
      this.searchQueue = requests;

      // Start processing in background
      this.processSearchQueue(operationId).catch(error => {
        logger.error('Error processing search queue:', error);
        bulkOperationRepository.updateOperation(operationId, {
          status: 'failed',
          execution_log: [{
            timestamp: new Date(),
            level: 'error',
            message: 'Search queue processing failed',
            details: { error: error.message }
          }]
        });
      });

      return operationId;
    } catch (error) {
      logger.error('Failed to initiate bulk search:', error);
      throw error;
    }
  }

  /**
   * Process the search queue with rate limiting
   */
  async processSearchQueue(operationId: string): Promise<void> {
    const startTime = Date.now();
    const settings = await settingsService.getSetting('torrent_bulk_concurrent_searches');
    const concurrentSearches = parseInt(settings?.value || '3');

    let processed = 0;

    // Fetch existing operation to get pre-populated results
    const existingOp = await bulkOperationRepository.getOperationStatus(operationId);
    const results: Record<string, unknown> = (existingOp?.results as Record<string, unknown>) || {};

    const stats = {
      movies: 0,
      tv_individual_episodes: 0,
      tv_season_packs: 0,
      no_results_count: 0,
      total_size_bytes: 0,
      average_score: 0
    };

    try {
      // Collect errors for batched reporting to avoid N+1 Sentry API calls
      const batchErrors: Array<{ message: string; error?: Error; context?: Record<string, unknown> }> = [];

      // Process in batches
      while (this.searchQueue.length > 0) {
        const batch = this.searchQueue.splice(0, concurrentSearches);

        // Process batch in parallel
        const batchResults = await Promise.all(
          batch.map(async (request) => {
            try {
              // Add delay to avoid rate limiting
              if (processed > 0) {
                await torrentSearchService.delay();
              }

              const searchResult = await torrentSearchService.searchForRequest(request);
              const { selected, allScored } = await torrentSearchService.selectBestTorrent(searchResult.torrents, request);

              // Store scoring decisions for detailed logging
              await bulkOperationRepository.storeScoringDecisions(operationId, request.id, {
                scoredTorrents: allScored.map((t, idx) => ({
                  title: t.title,
                  size: t.size,
                  seeders: t.seeders,
                  score: t.score,
                  index: idx
                })),
                selectedIndex: selected ? 0 : null
              });

              // Store filtering decisions for detailed logging
              await bulkOperationRepository.storeFilteringDecisions(operationId, request.id, {
                jackettResultsCount: searchResult.filteringStats?.totalResults || 0,
                filteringStats: searchResult.filteringStats || {},
                filteringDecisions: searchResult.filteringDecisions || [],
                searchQuery: searchResult.searchQuery,
                error: searchResult.error
              });

              // Update statistics
              if (request.type === 'movie') {
                stats.movies++;
              } else {
                stats.tv_individual_episodes++;
              }

              if (!selected) {
                stats.no_results_count++;
              } else {
                stats.total_size_bytes += selected.size;
              }

              return {
                request,
                torrents: searchResult.torrents,
                allScored, // All scored torrents for selection UI
                selected
              };
            } catch (error) {
              // Collect error for batched reporting instead of logging immediately
              const errorObj = error instanceof Error ? error : new Error(String(error));
              batchErrors.push({
                message: `Failed to search for request ${request.id}`,
                error: errorObj,
                context: {
                  requestId: request.id,
                  requestTitle: request.title,
                  requestType: request.type
                }
              });
              // Log error with structured logger for immediate visibility
              logger.error(`Failed to search for request ${request.id}:`, error);
              const errorMessage = errorObj.message;
              return {
                request,
                torrents: [],
                allScored: [],
                selected: null,
                error: errorMessage
              };
            }
          })
        );

        // Store results
        for (const result of batchResults) {
          results[`request_${result.request.id}`] = {
            request_info: {
              title: result.request.title,
              year: result.request.year,
              tmdb_id: result.request.tmdb_id,
              type: result.request.type
            },
            torrents_found: result.torrents,
            all_scored_torrents: result.allScored, // All scored torrents for selection UI
            selected_torrent: result.selected,
            error: result.error
          };

          processed++;

          // Log to database and send notifications
          await this.logToAvailabilityTable(operationId, result.request, result.torrents, result.selected);
        }

        // Update progress
        await bulkOperationRepository.updateOperation(operationId, {
          processed_requests: processed,
          results
        });

        // Log results count for debugging
        const resultsCount = Object.keys(results).length;
        logger.debug(`Progress: ${processed} processed, ${resultsCount} results stored`);

        // Broadcast progress via SSE
        progressBroadcaster.broadcastSearchProgress(operationId, processed, this.searchQueue.length + processed);
      }

      // Calculate final statistics
      interface SearchResult {
        selected_torrent?: { score?: { total?: number } };
      }
      const scores = Object.values(results)
        .map((r: unknown) => (r as SearchResult).selected_torrent?.score?.total)
        .filter((s): s is number => s !== undefined);

      stats.average_score = scores.length > 0
        ? scores.reduce((a, b) => a + b, 0) / scores.length
        : 0;

      const searchDuration = Date.now() - startTime;

      // Update operation as complete
      await bulkOperationRepository.updateOperation(operationId, {
        status: 'review',
        processed_requests: processed,
        results,
        stats: {
          ...stats,
          search_duration_ms: searchDuration
        },
        execution_log: [{
          timestamp: new Date(),
          level: 'info',
          message: `Search completed: ${processed} requests processed`,
          details: stats
        }]
      });

      logger.info(`Bulk search completed: ${processed} requests in ${searchDuration}ms`);

      // Send batched errors to Sentry if any occurred (prevents N+1 API calls)
      if (batchErrors.length > 0) {
        logBatchedErrors(batchErrors, {
          service: 'BulkSearch',
          operation: 'processSearchQueue',
          tags: {
            operationId,
            totalProcessed: processed.toString()
          },
          extra: {
            operationId,
            totalProcessed: processed,
            searchDuration
          }
        });
        logger.warn(`Bulk search completed with ${batchErrors.length} error(s) - see Sentry for details`);
      }

      // Small delay to ensure database commit is visible to other queries
      await new Promise(resolve => setTimeout(resolve, 100));

      // Broadcast completion event
      progressBroadcaster.broadcastSearchComplete(operationId, processed);

    } catch (error) {
      logger.error('Error in search queue processing:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      await bulkOperationRepository.updateOperation(operationId, {
        status: 'failed',
        execution_log: [{
          timestamp: new Date(),
          level: 'error',
          message: 'Search queue processing failed',
          details: { error: errorMessage }
        }]
      });
      throw error;
    }
  }

  /**
   * Log results to torrent_availability_logs table
   */
  private async logToAvailabilityTable(
    operationId: string,
    request: RequestItem,
    torrents: TorrentResult[],
    selected: SelectedTorrent | null
  ): Promise<void> {
    try {
      const logResult = await bulkOperationRepository.logAvailability(
        operationId,
        request,
        torrents,
        selected,
        {
          getBestQuality: this.getBestQuality.bind(this),
          getBestSeeders: this.getBestSeeders.bind(this),
          calculateHealthScore: this.calculateHealthScore.bind(this)
        }
      );

      if (!logResult) return;

      const { previousTorrentCount, newTorrentCount, requestData, bestQuality, bestSeeders, healthScore } = logResult;

      // Check if this is a new torrent discovery (went from 0 to > 0 torrents)
      // Skip notification if request was created recently (within 10 minutes) as admin already got notified
      const isRecentRequest = requestData.requested_at &&
        (Date.now() - new Date(requestData.requested_at).getTime()) < (10 * 60 * 1000); // 10 minutes

      if (previousTorrentCount === 0 && newTorrentCount > 0) {
        if (isRecentRequest) {
          logger.info(`Skipping torrent notification for "${request.title}" - request is recent, admin already notified`);
          return;
        }

        logger.info(`New torrent availability detected for "${request.title}" during bulk search - sending admin notifications`);

        // Determine media type
        const mediaType: 'movie' | 'tvshow' = request.type === 'episode' ? 'tvshow' : 'movie';
        
        // Send email notification to admins only
        try {
          const adminUsers = await pool.query('SELECT id, email, username FROM users WHERE is_admin = true AND email IS NOT NULL');

          for (const admin of adminUsers.rows) {
            await emailService.sendAdminTorrentAvailableEmail({
              toEmail: admin.email,
              toName: admin.username,
              toUserId: admin.id,
              toUsername: admin.username,
              adminName: requestData.username, // Original requester name for email template
              requestId: request.id,
              // Unified media data
              mediaTitle: request.title,
              mediaType: mediaType,
              mediaYear: request.year?.toString(),
              mediaId: request.tmdb_id,
              // Legacy movie fields for backward compatibility
              movieTitle: request.title,
              movieYear: request.year?.toString(),
              torrentAvailability: {
                count: newTorrentCount,
                healthScore: healthScore,
                bestQuality: bestQuality,
                bestSeeders: bestSeeders
              }
            });
          }

          logger.info(`📧 Sent torrent available admin emails for "${request.title}" to ${adminUsers.rows.length} admin(s)`);
        } catch (emailError) {
          logger.error(`❌ Failed to send torrent available admin emails for "${request.title}":`, emailError);
        }

        // Send push notification to admins only
        try {
          await pushNotificationService.sendAdminTorrentAvailableNotification({
            mediaTitle: request.title,
            mediaType: mediaType,
            mediaYear: request.year?.toString(),
            mediaId: request.tmdb_id,
            requestId: request.id,
            userId: requestData.user_id,
            requesterName: requestData.username,
            torrentCount: newTorrentCount,
            bestQuality: bestQuality,
            bestSeeders: bestSeeders,
            // TV show specific fields
            seasonNumber: request.season_number || undefined,
            episodeNumbers: request.episode_number ? [request.episode_number] : undefined
          });

          logger.info(`🔔 Sent torrent available admin push notification for "${request.title}"`);
        } catch (pushError) {
          logger.error(`❌ Failed to send torrent available admin push notification for "${request.title}":`, pushError);
        }
      }
    } catch (error) {
      logger.error('Failed to log to availability table:', error);
    }
  }

  /**
   * Get the best quality from torrent results
   */
  private getBestQuality(torrents: Array<{ quality?: string }>): string | null {
    if (torrents.length === 0) return null;

    // Quality priority: 4K > 1080p > 720p > others
    const qualityPriority: Record<string, number> = {
      '2160p': 4,
      '4K': 4,
      '1080p': 3,
      '720p': 2,
      '480p': 1,
      'SD': 0
    };

    let bestQuality: string | null = null;
    let bestPriority = -1;

    for (const torrent of torrents) {
      if (torrent.quality) {
        const priority = qualityPriority[torrent.quality] ?? 0;
        if (priority > bestPriority) {
          bestPriority = priority;
          bestQuality = torrent.quality;
        }
      }
    }

    return bestQuality;
  }

  /**
   * Get the best seeder count from torrent results
   */
  private getBestSeeders(torrents: Array<{ seeders: number }>): number {
    if (torrents.length === 0) return 0;
    return Math.max(...torrents.map(t => t.seeders || 0));
  }

  /**
   * Calculate health score (0-4) based on seeders
   */
  private calculateHealthScore(seeders: number): number {
    if (seeders === 0) return 0;
    if (seeders < 3) return 1;
    if (seeders < 10) return 2;
    if (seeders < 50) return 3;
    return 4;
  }

  /**
   * Get operation status and results
   */
  async getOperationStatus(operationId: string): Promise<BulkOperation | null> {
    return bulkOperationRepository.getOperationStatus(operationId);
  }

  /**
   * Update torrent selection for a request
   */
  async updateSelection(
    operationId: string,
    requestId: number,
    torrentIndex: number
  ): Promise<void> {
    const operation = await bulkOperationRepository.getOperationStatus(operationId);
    if (!operation) {
      throw new Error('Operation not found');
    }

    const requestKey = `request_${requestId}`;
    interface RequestResult {
      torrents_found: unknown[];
      all_scored_torrents?: unknown[];
      selected_torrent?: unknown;
      manual_override?: boolean;
    }
    const requestResult = operation.results[requestKey] as RequestResult | undefined;

    // Use all_scored_torrents (what the UI uses) instead of torrents_found
    const torrentsArray = requestResult?.all_scored_torrents || requestResult?.torrents_found || [];

    if (!requestResult || !torrentsArray[torrentIndex]) {
      throw new Error('Invalid torrent index');
    }

    // Update selected torrent
    requestResult.selected_torrent = torrentsArray[torrentIndex];
    requestResult.manual_override = true;

    // Save updated results
    await bulkOperationRepository.updateOperation(operationId, {
      results: operation.results
    });

    logger.info(`Updated selection for request ${requestId} to torrent index ${torrentIndex}`);
  }

  /**
   * Update season pack torrent selection for a TV show grouping
   */
  async updateSeasonPackSelection(
    operationId: string,
    groupingKey: string,
    torrentIndex: number
  ): Promise<void> {
    const operation = await bulkOperationRepository.getOperationStatus(operationId);
    if (!operation) {
      throw new Error('Operation not found');
    }

    // Own keys only: `__proto__` or `constructor` must never resolve to a
    // prototype that the assignment below would then mutate.
    if (!operation.tv_groupings || !Object.prototype.hasOwnProperty.call(operation.tv_groupings, groupingKey)) {
      throw new Error('Grouping not found');
    }

     
    const grouping = operation.tv_groupings[groupingKey] as any;

    if (!grouping.seasonPackResult || !grouping.seasonPackResult.torrents) {
      throw new Error('No season pack results available for this grouping');
    }

    const selectedTorrent = grouping.seasonPackResult.torrents[torrentIndex];
    if (!selectedTorrent) {
      throw new Error('Invalid torrent index');
    }

    // Update selected season pack
    grouping.seasonPackResult.selected = selectedTorrent;
     

    // Save updated groupings
    await bulkOperationRepository.updateOperation(operationId, {
      tv_groupings: operation.tv_groupings
    });

    logger.info(`Updated season pack selection for grouping ${groupingKey} to torrent index ${torrentIndex}`);
  }

  /**
   * Toggle execution mode for a TV show grouping (season pack vs individual episodes)
   */
  async updateGroupingMode(
    operationId: string,
    groupingKey: string,
    mode: 'season_pack' | 'individual'
  ): Promise<void> {
    const operation = await bulkOperationRepository.getOperationStatus(operationId);
    if (!operation) {
      throw new Error('Operation not found');
    }

    // Own keys only: `__proto__` or `constructor` must never resolve to a
    // prototype that the assignment below would then mutate.
    if (!operation.tv_groupings || !Object.prototype.hasOwnProperty.call(operation.tv_groupings, groupingKey)) {
      throw new Error('Grouping not found');
    }

     
    const grouping = operation.tv_groupings[groupingKey] as any;

    // Update selected mode
    grouping.selectedMode = mode;
     

    // Save updated groupings
    await bulkOperationRepository.updateOperation(operationId, {
      tv_groupings: operation.tv_groupings
    });

    logger.info(`Updated grouping mode to ${mode} for ${groupingKey} in operation ${operationId}`);
  }
}

// Export singleton instance
export const bulkSearchService = new BulkSearchService();
export default bulkSearchService;
