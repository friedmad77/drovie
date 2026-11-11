import { createServiceLogger } from '../../../utils/logger';
import { pool } from '../../../shared/database/db';
import { BulkOperation } from './bulkSearchService';

const logger = createServiceLogger('BulkOperationRepository');

/**
 * Repository for bulk torrent operation database operations
 *
 * Handles all CRUD operations for bulk_torrent_operations table,
 * including operation creation, updates, and queries.
 */
class BulkOperationRepository {
  /**
   * Create a new operation record in database
   */
  async createOperation(userId: number): Promise<string> {
    const result = await pool.query(`
      INSERT INTO bulk_torrent_operations (created_by, status)
      VALUES ($1, 'initializing')
      RETURNING id
    `, [userId]);

    return result.rows[0].id;
  }

  /**
   * Update operation record with partial updates
   */
  async updateOperation(operationId: string, updates: Partial<BulkOperation>): Promise<void> {
    const updateFields = [];
    const values = [operationId];
    let paramIndex = 2;

    if (updates.status !== undefined) {
      updateFields.push(`status = $${paramIndex++}`);
      values.push(updates.status);
    }

    if (updates.total_requests !== undefined) {
      updateFields.push(`total_requests = $${paramIndex++}`);
      values.push(String(updates.total_requests));
    }

    if (updates.processed_requests !== undefined) {
      updateFields.push(`processed_requests = $${paramIndex++}`);
      values.push(String(updates.processed_requests));
    }

    if (updates.results !== undefined) {
      // Use JSONB merge operator to append results instead of replacing
      updateFields.push(`results = COALESCE(results, '{}'::jsonb) || $${paramIndex++}::jsonb`);
      values.push(JSON.stringify(updates.results));
    }

    if (updates.tv_groupings !== undefined) {
      updateFields.push(`tv_groupings = $${paramIndex++}`);
      values.push(JSON.stringify(updates.tv_groupings));
    }

    if (updates.stats !== undefined) {
      updateFields.push(`stats = $${paramIndex++}`);
      values.push(JSON.stringify(updates.stats));
    }

    if (updates.execution_log !== undefined) {
      updateFields.push(`execution_log = execution_log || $${paramIndex++}::jsonb`);
      values.push(JSON.stringify(updates.execution_log));
    }

    if (updateFields.length > 0) {
      await pool.query(`
        UPDATE bulk_torrent_operations
        SET ${updateFields.join(', ')}
        WHERE id = $1
      `, values);
    }
  }

  /**
   * Get operation status and results by ID
   */
  async getOperationStatus(operationId: string): Promise<BulkOperation | null> {
    const result = await pool.query(`
      SELECT * FROM bulk_torrent_operations WHERE id = $1
    `, [operationId]);

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];
    return {
      id: row.id,
      status: row.status,
      created_at: row.created_at,
      created_by: row.created_by,
      total_requests: row.total_requests,
      processed_requests: row.processed_requests,
      successful_transfers: row.successful_transfers,
      failed_transfers: row.failed_transfers,
      results: row.results || {},
      tv_groupings: row.tv_groupings || {},
      duplicate_check_results: row.duplicate_check_results || {},
      completed_transfer_ids: row.completed_transfer_ids || [],
      execution_log: row.execution_log || [],
      stats: row.stats || {}
    };
  }

  /**
   * Store filtering decisions in operation results for detailed logging
   */
  async storeFilteringDecisions(
    operationId: string,
    requestId: number,
    filteringData: {
      jackettResultsCount: number;
      filteringStats: unknown;
      filteringDecisions: unknown[];
      searchQuery: string;
      error?: string;
    }
  ): Promise<void> {
    try {
      // Use JSONB operators to atomically update nested path without race conditions
      // This ensures concurrent updates to different requestIds don't overwrite each other
      await pool.query(`
        UPDATE bulk_torrent_operations
        SET results = jsonb_set(
          jsonb_set(
            results,
            '{detailedLogs}',
            COALESCE(results->'detailedLogs', '{}'::jsonb),
            true
          ),
          array['detailedLogs', $2::text],
          jsonb_set(
            COALESCE(results->'detailedLogs'->$2::text, '{}'::jsonb),
            '{filtering}',
            $3::jsonb,
            true
          ),
          true
        )
        WHERE id = $1
      `, [operationId, requestId.toString(), JSON.stringify(filteringData)]);

      logger.debug(`Stored filtering decisions for request ${requestId} in operation ${operationId}`);
    } catch (error) {
      logger.error(`Failed to store filtering decisions for request ${requestId}:`, error);
      // Don't throw - this is non-critical logging functionality
    }
  }

  /**
   * Store scoring decisions in operation results for detailed logging
   */
  async storeScoringDecisions(
    operationId: string,
    requestId: number,
    scoringData: {
      scoredTorrents: unknown[];
      selectedIndex: number | null;
    }
  ): Promise<void> {
    try {
      // Use JSONB operators to atomically update nested path without race conditions
      // This ensures concurrent updates to different requestIds don't overwrite each other
      await pool.query(`
        UPDATE bulk_torrent_operations
        SET results = jsonb_set(
          jsonb_set(
            results,
            '{detailedLogs}',
            COALESCE(results->'detailedLogs', '{}'::jsonb),
            true
          ),
          array['detailedLogs', $2::text],
          jsonb_set(
            COALESCE(results->'detailedLogs'->$2::text, '{}'::jsonb),
            '{scoring}',
            $3::jsonb,
            true
          ),
          true
        )
        WHERE id = $1
      `, [operationId, requestId.toString(), JSON.stringify(scoringData)]);

      logger.debug(`Stored scoring decisions for request ${requestId} in operation ${operationId}`);
    } catch (error) {
      logger.error(`Failed to store scoring decisions for request ${requestId}:`, error);
      // Don't throw - this is non-critical logging functionality
    }
  }

  /**
   * Log results to torrent_availability_logs table and update request
   */
  async logAvailability(
    operationId: string,
    request: {
      id: number;
      title: string;
      year?: number;
      tmdb_id: number;
    },
    torrents: Array<{ quality?: string; seeders: number }>,
    selected: { score?: { total?: number } } | null,
    helpers: {
      getBestQuality: (torrents: Array<{ quality?: string }>) => string | null;
      getBestSeeders: (torrents: Array<{ seeders: number }>) => number;
      calculateHealthScore: (seeders: number) => number;
    }
  ): Promise<{
    previousTorrentCount: number;
    newTorrentCount: number;
    requestData: {
      id: number;
      tmdb_id: number;
      title: string;
      year: number;
      torrent_count: number;
      user_id: number;
      requested_at: Date;
      username: string;
      email: string;
    };
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number;
  } | undefined> {
    try {
      // Find the best quality and seeders from all torrents
      const bestQuality = selected && 'quality' in selected && selected.quality
        ? selected.quality as string
        : helpers.getBestQuality(torrents);
      const bestSeeders = selected && 'seeders' in selected && selected.seeders
        ? selected.seeders as number
        : helpers.getBestSeeders(torrents);
      const healthScore = helpers.calculateHealthScore(bestSeeders);

      // Get current request state to check if this is a new torrent discovery
      const currentStateQuery = `
        SELECT r.id, r.tmdb_id, r.title, r.year, r.torrent_count, r.user_id, r.requested_at,
               r.content_type, r.show_id, r.season_number, r.episode_number,
               u.username, u.email
        FROM requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.id = $1
      `;

      const currentStateResult = await pool.query(currentStateQuery, [request.id]);

      if (currentStateResult.rows.length === 0) {
        logger.warn(`Request ${request.id} not found during bulk search logging`);
        return;
      }

      const requestData = currentStateResult.rows[0];
      const previousTorrentCount = requestData.torrent_count || 0;
      const newTorrentCount = torrents.length;

      // Insert log entry
      await pool.query(`
        INSERT INTO torrent_availability_logs (
          request_id,
          operation_type,
          bulk_operation_id,
          torrents_json,
          selected_torrent,
          auto_score,
          torrent_count,
          best_quality,
          best_seeders,
          health_score
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [
        request.id,
        'bulk',
        operationId,
        JSON.stringify(torrents),
        selected ? JSON.stringify(selected) : null,
        selected?.score?.total || null,
        torrents.length,
        bestQuality,
        bestSeeders,
        healthScore
      ]);

      // Update the request record with torrent availability data
      await this.updateRequestAvailability(
        request.id,
        torrents.length,
        bestQuality,
        bestSeeders,
        healthScore
      );

      // Return data needed for notifications
      return {
        previousTorrentCount,
        newTorrentCount,
        requestData: requestData as {
          id: number;
          tmdb_id: number;
          title: string;
          year: number;
          torrent_count: number;
          user_id: number;
          requested_at: Date;
          username: string;
          email: string;
        },
        bestQuality,
        bestSeeders,
        healthScore
      };
    } catch (error) {
      logger.error('Failed to log to availability table:', error);
      return undefined;
    }
  }

  /**
   * Update request record with torrent availability information
   */
  async updateRequestAvailability(
    requestId: number,
    torrentCount: number,
    bestQuality: string | null,
    bestSeeders: number,
    healthScore: number
  ): Promise<void> {
    try {
      await pool.query(`
        UPDATE requests
        SET
          torrent_count = $1,
          torrent_best_quality = $2,
          torrent_best_seeders = $3,
          torrent_health_score = $4,
          torrent_last_checked = NOW()
        WHERE id = $5
      `, [
        torrentCount,
        bestQuality,
        bestSeeders,
        healthScore,
        requestId
      ]);

      logger.debug(`Updated request ${requestId} with torrent availability: ${torrentCount} torrents, best: ${bestQuality} @ ${bestSeeders} seeders`);
    } catch (error) {
      logger.error(`Failed to update request ${requestId} availability:`, error);
      // Don't throw - this is a non-critical update
    }
  }

  /**
   * Fetch movie and TV episode requests for bulk processing
   */
  async fetchRequests(requestIds?: number[]): Promise<Array<{
    id: number;
    type: 'movie' | 'episode';
    tmdb_id: number;
    title: string;
    year?: number;
    imdb_id?: string;
    show_name?: string;
    season_number?: number;
    episode_number?: number;
    episode_title?: string;
    air_date?: string;
    tv_request_id?: number;
  }>> {
    const requests: Array<{
      id: number;
      type: 'movie' | 'episode';
      tmdb_id: number;
      title: string;
      year?: number;
      imdb_id?: string;
      show_name?: string;
      season_number?: number;
      episode_number?: number;
      episode_title?: string;
      air_date?: string;
      tv_request_id?: number;
    }> = [];

    // Fetch movie requests
    const movieQuery = requestIds
      ? `SELECT * FROM requests WHERE id = ANY($1) AND status IN ('pending', 'wanted') AND (content_type = 'movie' OR content_type IS NULL)`
      : `SELECT * FROM requests WHERE status IN ('pending', 'wanted') AND (content_type = 'movie' OR content_type IS NULL)`;

    const movieParams = requestIds ? [requestIds] : [];
    const movieResults = await pool.query(movieQuery, movieParams);

    for (const row of movieResults.rows) {
      requests.push({
        id: row.id,
        type: 'movie',
        tmdb_id: row.tmdb_id,
        title: row.title,
        year: row.year,
        imdb_id: row.imdb_id
      });
    }
    logger.info(`[fetchRequests] Fetched ${movieResults.rows.length} movie requests`);

    // Fetch TV episode requests using the unified requests table
    // Join with tv_shows to get the clean show title and first_air_date year
    const tvQuery = `
      SELECT
        r.id,
        r.season_number,
        r.episode_number,
        r.episode_title,
        r.tmdb_id,
        ts.show_title,
        EXTRACT(YEAR FROM ts.first_air_date) AS show_year
      FROM requests r
      LEFT JOIN tv_shows ts ON r.show_id = ts.id
      WHERE r.content_type = 'episode' AND r.status IN ('pending', 'wanted')
    `;

    const tvResults = await pool.query(tvQuery);

    for (const row of tvResults.rows) {
      const showTitle = row.show_title || row.title; // Fallback to title if show_title is null
      const showYear = row.show_year ? Number(row.show_year) : undefined;
      requests.push({
        id: row.id,
        type: 'episode',
        tmdb_id: row.tmdb_id,
        title: `${showTitle} S${String(row.season_number).padStart(2, '0')}E${String(row.episode_number).padStart(2, '0')}`,
        year: showYear,
        show_name: showTitle,
        season_number: row.season_number,
        episode_number: row.episode_number,
        episode_title: row.episode_title
      });
    }
    logger.info(`[fetchRequests] Fetched ${tvResults.rows.length} TV episode requests`);
    logger.info(`[fetchRequests] TV episode IDs from query: ${tvResults.rows.map(r => r.id).join(', ')}`);
    logger.info(`[fetchRequests] Total requests to return: ${requests.length}`);

    return requests;
  }
}

// Export singleton instance
export const bulkOperationRepository = new BulkOperationRepository();
export default bulkOperationRepository;
