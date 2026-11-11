import { Router, Request } from 'express';
import { pool } from '../../../shared/database/db';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import settingsService from '../../admin/services/settingsService';
import { getAvailabilityService } from '../../requests/services/availabilityService';
import emailService from '../../admin/services/emailService';
import pushNotificationService from '../../external-services/services/pushNotificationService';
import { groupEpisodesBySeasonNumber } from '../../../shared/utils/tvShowTransformers';
import { stampAvailableAtWhen } from '../../../shared/utils/requestSql';
import { normalizeProgress } from '../../../shared/utils/progressNormalization';
import putioService, { PutioTransferAlreadyExistsError } from '../../external-services/services/putioService';
import { releaseInFlightTransfers } from '../../external-services/services/putioTransferRelease';
import { plexMissingSql } from '../../external-services/services/plexMissing';
import { sseManager } from '../../../shared/services/sseManager';
import { transferStateTracker } from '../../external-services/services/transferStateTracker';

import { createServiceLogger } from '../../../utils/logger';
import { posterUrl, backdropUrl } from '../../../shared/tmdb/imageUrls';

const logger = createServiceLogger('TVShowRequests');
const router = Router();

interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    username: string;
    email: string;
    isAdmin: boolean;
  };
}


// Get all TV show requests as individual episodes (for accurate torrent availability)
router.get('/episodes', authenticateToken, async (_req, res) => {
  try {
    const query = `
      SELECT
        r.id as request_id,
        r.season_number,
        r.episode_number,
        r.episode_title,
        r.episode_air_date,
        r.status,
        r.notes,
        r.requested_at,
        r.user_id,
        r.archived_at,
        r.plex_available,
        r.putio_transfer_id,
        r.putio_transfer_status,
        r.putio_transfer_progress,
        r.putio_transfer_completion_progress,
        r.putio_transfer_speed,
        r.putio_transfer_eta,
        r.putio_transfer_added_at,
        r.putio_transfer_completed_at,
        ${plexMissingSql('r')} AS plex_missing,
        r.notification_sent,
        r.notification_sent_at,
        r.torrent_count,
        r.torrent_best_quality,
        r.torrent_best_seeders,
        r.torrent_health_score,
        r.torrent_last_checked,
        -- TV show data
        ts.id as show_db_id,
        ts.tmdb_id,
        ts.show_title,
        ts.show_overview,
        ts.poster_path,
        ts.backdrop_path,
        ts.first_air_date,
        ts.vote_average,
        ts.genre_ids,
        ts.number_of_seasons,
        ts.number_of_episodes,
        ts.imdb_id,
        ts.content_rating,
        -- User data
        u.username
      FROM requests r
      INNER JOIN tv_shows ts ON ts.id = r.show_id
      LEFT JOIN users u ON u.id = r.user_id
      WHERE r.content_type = 'episode'
      ORDER BY r.requested_at DESC, ts.show_title, r.season_number, r.episode_number
    `;
    
    const result = await pool.query(query);

    // Overlay live stall state from the in-memory tracker. The DB doesn't
    // persist isStalled/stalledSince — they live only in transferStateTracker
    // — so without this overlay the REST response would always report
    // isStalled:false and clients would lose the amber stalled state on every
    // refresh until an SSE transition event re-fired.
    const stallByTransferId = transferStateTracker.getStallStateByTransferId();

    const episodes = result.rows.map(row => {
      const stall = stallByTransferId.get(row.putio_transfer_id);
      const episodeData = {
        id: row.request_id,
        tvshow: {
          id: row.tmdb_id,
          name: row.show_title,
          overview: row.show_overview,
          poster_path: row.poster_path,
          backdrop_path: row.backdrop_path,
          first_air_date: row.first_air_date,
          vote_average: row.vote_average,
          genre_ids: row.genre_ids || [],
          number_of_seasons: row.number_of_seasons,
          number_of_episodes: row.number_of_episodes,
          imdb_id: row.imdb_id,
          content_rating: row.content_rating,
          isAvailableOnPlex: row.plex_available,
          isManualOverride: false
        },
        seasonNumber: row.season_number,
        episodeNumber: row.episode_number,
        episodeTitle: row.episode_title,
        episodeAirDate: row.episode_air_date ? row.episode_air_date.toISOString().split('T')[0] : null,
        requestedBy: row.username,
        requestedAt: row.requested_at,
        status: row.status,
        notes: row.notes,
        archivedAt: row.archived_at,
        putioTransferId: row.putio_transfer_id,
        putioTransferStatus: row.putio_transfer_status,
        putioTransferProgress: row.putio_transfer_progress,
        putioTransferCompletionProgress: row.putio_transfer_completion_progress,
        putioTransferSpeed: row.putio_transfer_speed,
        putioTransferEta: row.putio_transfer_eta,
        putioTransferAddedAt: row.putio_transfer_added_at,
        putioTransferCompletedAt: row.putio_transfer_completed_at,
        putioTransferIsStalled: stall?.isStalled ?? false,
        putioTransferStalledSince: stall?.stalledSince ?? null,
        putioTransferPlexMissing: row.plex_missing === true,
        notificationSent: row.notification_sent,
        notificationSentAt: row.notification_sent_at,
        // Episode-specific torrent availability
        torrent_count: row.torrent_count,
        torrent_best_quality: row.torrent_best_quality,
        torrent_best_seeders: row.torrent_best_seeders,
        torrent_health_score: row.torrent_health_score,
        torrent_last_checked: row.torrent_last_checked
      };

      return episodeData;
    });
    
    res.json(episodes);
  } catch (error) {
    logger.error('❌ Error fetching TV episode requests:', error);
    res.status(500).json({ error: 'Failed to fetch TV episode requests' });
  }
});

// Get all TV show requests (grouped by show from unified requests table)
router.get('/', authenticateToken, async (_req, res) => {
  try {
    const query = `
      WITH episode_aggregates AS (
        SELECT 
          ts.id as show_db_id,
          ts.tmdb_id,
          ts.show_title,
          ts.show_overview,
          ts.poster_path,
          ts.backdrop_path,
          ts.first_air_date,
          ts.vote_average,
          ts.genre_ids,
          ts.number_of_seasons,
          ts.number_of_episodes,
          ts.imdb_id,
          ts.content_rating,
          ts.created_at,
          ts.updated_at,
          -- Aggregate episode data by show
          ARRAY_AGG(DISTINCT r.season_number ORDER BY r.season_number) FILTER (WHERE r.season_number IS NOT NULL) as requested_seasons,
          -- Use simple JSON format instead of nested aggregates
          JSON_AGG(
            JSON_BUILD_OBJECT(
              'season', r.season_number,
              'episode', r.episode_number
            ) ORDER BY r.season_number, r.episode_number
          ) FILTER (WHERE r.season_number IS NOT NULL AND r.episode_number IS NOT NULL) as requested_episodes,
          -- Get user data from first episode request
          (ARRAY_AGG(u.username ORDER BY r.requested_at))[1] as requested_by,
          MIN(r.requested_at) as requested_at,
          -- Get most restrictive status (pending < wanted < acquiring < available, rejected)
          CASE 
            WHEN 'rejected' = ANY(ARRAY_AGG(r.status)) THEN 'rejected'
            WHEN 'pending' = ANY(ARRAY_AGG(r.status)) THEN 'pending'
            WHEN 'wanted' = ANY(ARRAY_AGG(r.status)) THEN 'wanted'
            WHEN 'acquiring' = ANY(ARRAY_AGG(r.status)) THEN 'acquiring'
            ELSE 'available'
          END as aggregated_status,
          -- Notes from first request
          (ARRAY_AGG(r.notes ORDER BY r.requested_at) FILTER (WHERE r.notes IS NOT NULL))[1] as notes,
          -- Status timestamps
          MIN(r.archived_at) as archived_at,
          MIN(r.available_at) as available_at,
          -- Plex integration - check if any episode is available
          BOOL_OR(r.plex_available) as is_available_on_plex,
          -- Put.io tracking - from first episode
          (ARRAY_AGG(r.putio_transfer_id ORDER BY r.requested_at) FILTER (WHERE r.putio_transfer_id IS NOT NULL))[1] as putio_transfer_id,
          (ARRAY_AGG(r.putio_transfer_added_at ORDER BY r.requested_at) FILTER (WHERE r.putio_transfer_added_at IS NOT NULL))[1] as putio_transfer_added_at,
          (ARRAY_AGG(r.putio_transfer_completed_at ORDER BY r.requested_at) FILTER (WHERE r.putio_transfer_completed_at IS NOT NULL))[1] as putio_transfer_completed_at,
          -- Notifications
          BOOL_OR(r.notification_sent) as notification_sent,
          MIN(r.notification_sent_at) as notification_sent_at,
          -- Torrent availability
          MAX(r.torrent_count) as torrent_count,
          (ARRAY_AGG(r.torrent_best_quality ORDER BY r.torrent_best_quality DESC NULLS LAST) FILTER (WHERE r.torrent_best_quality IS NOT NULL))[1] as torrent_best_quality,
          MAX(r.torrent_best_seeders) as torrent_best_seeders,
          MAX(r.torrent_health_score) as torrent_health_score,
          MAX(r.torrent_last_checked) as torrent_last_checked
        FROM tv_shows ts
        INNER JOIN requests r ON r.show_id = ts.id AND r.content_type = 'episode'
        LEFT JOIN users u ON u.id = r.user_id
        GROUP BY ts.id, ts.tmdb_id, ts.show_title, ts.show_overview, ts.poster_path, 
                 ts.backdrop_path, ts.first_air_date, ts.vote_average, ts.genre_ids,
                 ts.number_of_seasons, ts.number_of_episodes, ts.imdb_id, ts.content_rating,
                 ts.created_at, ts.updated_at
        ORDER BY requested_at DESC
      )
      SELECT 
        show_db_id as id,
        tmdb_id,
        show_title,
        show_overview,
        poster_path,
        backdrop_path,
        first_air_date,
        vote_average,
        genre_ids,
        number_of_seasons,
        number_of_episodes,
        imdb_id,
        content_rating,
        requested_seasons,
        requested_episodes,
        requested_by,
        requested_at,
        aggregated_status as status,
        notes,
        archived_at,
        available_at,
        is_available_on_plex,
        putio_transfer_id,
        putio_transfer_added_at,
        putio_transfer_completed_at,
        notification_sent,
        notification_sent_at,
        created_at,
        updated_at,
        torrent_count,
        torrent_best_quality,
        torrent_best_seeders,
        torrent_health_score,
        torrent_last_checked
      FROM episode_aggregates
    `;
    
    logger.info('📺 Executing TV requests query with aggregated episodes');
    const result = await pool.query(query);


    const requests = result.rows.map(row => ({
      id: row.id,
      tvshow: {
        id: row.tmdb_id,
        name: row.show_title,
        overview: row.show_overview,
        poster_path: row.poster_path,
        backdrop_path: row.backdrop_path,
        first_air_date: row.first_air_date,
        vote_average: row.vote_average,
        genre_ids: row.genre_ids || [],
        number_of_seasons: row.number_of_seasons,
        number_of_episodes: row.number_of_episodes,
        imdb_id: row.imdb_id,
        content_rating: row.content_rating,
        isAvailableOnPlex: row.is_available_on_plex,
        isManualOverride: false // Not applicable in new schema
      },
      requestedBy: row.requested_by,
      requestedAt: row.requested_at,
      status: row.status,
      notes: row.notes,
      requestedSeasons: row.requested_seasons || [],
      requestedEpisodes: row.requested_episodes && row.requested_episodes.length > 0
        ? groupEpisodesBySeasonNumber(row.requested_episodes)
        : {},
      // Status timestamps
      approvedAt: null, // Not available in unified schema
      rejectedAt: null, // Not available in unified schema
      availableAt: row.available_at,
      archivedAt: row.archived_at,
      // Plex integration
      plexLibraryName: null, // Not tracked per episode in new schema
      // Put.io tracking
      putioTransferId: row.putio_transfer_id,
      putioTransferStatus: null, // Not aggregated
      putioTransferProgress: null, // Not aggregated
      putioTransferSpeed: null, // Not aggregated
      putioTransferEta: null, // Not aggregated
      putioTransferAddedAt: row.putio_transfer_added_at,
      putioTransferCompletedAt: row.putio_transfer_completed_at,
      // Notifications
      notificationSent: row.notification_sent,
      notificationSentAt: row.notification_sent_at,
      // Audit
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      // Torrent availability
      torrent_count: row.torrent_count,
      torrent_best_quality: row.torrent_best_quality,
      torrent_best_seeders: row.torrent_best_seeders,
      torrent_health_score: row.torrent_health_score,
      torrent_last_checked: row.torrent_last_checked
    }));

    logger.info(`📺 Fetched ${requests.length} TV show requests`);

    res.json(requests);
  } catch (error) {
    logger.error('❌ Error fetching TV show requests:', error);
    logger.error('❌ Error details:', {
      message: error instanceof Error ? error.message : 'Unknown error',
      code: (error as {code?: string})?.code,
      position: (error as {position?: string})?.position,
      severity: (error as {severity?: string})?.severity
    });
    res.status(500).json({ error: 'Failed to fetch TV show requests' });
  }
});

// Create a new TV show request (creates individual episode requests)
router.post('/', authenticateToken, async (req, res) => {
  try {
    const {
      tmdbId,
      showTitle,
      showOverview,
      posterPath,
      backdropPath,
      firstAirDate,
      voteAverage,
      genreIds,
      numberOfSeasons,
      numberOfEpisodes,
      imdbId,
      contentRating,
      // requestedSeasons = [], // Array of season numbers - unused in new schema
      requestedEpisodes = {}, // Object like {"1": [1,2,3], "2": "all"}
      episodeMetadata = {}, // Object like {"1": {"1": {title: "Pilot", airDate: "2020-01-01"}, "2": {...}}}
      notes
    } = req.body;

    const user = (req as AuthenticatedRequest).user;

    if (!user || !user.id) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (!tmdbId || !showTitle) {
      return res.status(400).json({ error: 'TMDB ID and show title are required' });
    }

    // Begin transaction for atomic operation
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Step 1: Ensure TV show exists in tv_shows table (insert or update)
      const showResult = await client.query(`
        INSERT INTO tv_shows (
          tmdb_id, show_title, show_overview, poster_path, backdrop_path,
          first_air_date, vote_average, genre_ids, number_of_seasons, 
          number_of_episodes, imdb_id, content_rating
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        ON CONFLICT (tmdb_id) DO UPDATE SET
          show_title = EXCLUDED.show_title,
          show_overview = EXCLUDED.show_overview,
          poster_path = EXCLUDED.poster_path,
          backdrop_path = EXCLUDED.backdrop_path,
          first_air_date = EXCLUDED.first_air_date,
          vote_average = EXCLUDED.vote_average,
          genre_ids = EXCLUDED.genre_ids,
          number_of_seasons = EXCLUDED.number_of_seasons,
          number_of_episodes = EXCLUDED.number_of_episodes,
          imdb_id = EXCLUDED.imdb_id,
          content_rating = EXCLUDED.content_rating,
          updated_at = CURRENT_TIMESTAMP
        RETURNING id
      `, [tmdbId, showTitle, showOverview, posterPath, backdropPath, 
          firstAirDate, voteAverage, genreIds, numberOfSeasons, 
          numberOfEpisodes, imdbId, contentRating]);
      
      const showId = showResult.rows[0].id;
      
      // Step 2: Check for existing episode requests by this user for this show
      const existingEpisodes = await client.query(`
        SELECT season_number, episode_number 
        FROM requests 
        WHERE show_id = $1 AND user_id = $2 AND content_type = 'episode' AND status != 'rejected'
      `, [showId, user.id]);
      
      // Create a set of existing episodes for quick lookup
      const existingEpisodeSet = new Set(
        existingEpisodes.rows.map(row => `${row.season_number}:${row.episode_number}`)
      );
      
      // Step 3: Prepare episodes to insert and check for conflicts
      const episodesToInsert: Array<{seasonNumber: number, episodeNumber: number, episodeTitle?: string, episodeAirDate?: string | null}> = [];
      const conflicts: Array<string> = [];
      
      // Process requested episodes
      for (const [seasonStr, episodes] of Object.entries(requestedEpisodes)) {
        const seasonNumber = parseInt(seasonStr);
        if (isNaN(seasonNumber)) continue;
        
        const episodeList = Array.isArray(episodes) ? episodes : [];
        
        for (const episodeNumber of episodeList) {
          const episodeKey = `${seasonNumber}:${episodeNumber}`;

          if (existingEpisodeSet.has(episodeKey)) {
            conflicts.push(`Season ${seasonNumber}, Episode ${episodeNumber}`);
          } else {
            // Get episode metadata if provided, otherwise use default
            const seasonMetadata = episodeMetadata[seasonStr] || {};
            const epMetadata = seasonMetadata[episodeNumber] || {};

            episodesToInsert.push({
              seasonNumber,
              episodeNumber,
              episodeTitle: epMetadata.title || `Episode ${episodeNumber}`,
              episodeAirDate: epMetadata.airDate || null
            });
          }
        }
      }
      
      // If there are conflicts, return error
      if (conflicts.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'Request already exists',
          details: `You have already requested: ${conflicts.join(', ')}`
        });
      }
      
      // If no episodes specified, return error (require specific episodes)
      if (episodesToInsert.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'No episodes specified',
          details: 'Please specify which episodes you want to request'
        });
      }

      // Step 4: Insert individual episode requests
      // Note: Torrent availability checking moved AFTER transaction to prevent blocking
      const insertedEpisodes = [];

      for (const episode of episodesToInsert) {
        const episodeResult = await client.query(`
          INSERT INTO requests (
            content_type, show_id, season_number, episode_number, episode_title, episode_air_date,
            tmdb_id, title, status, user_id, requestor_email, notes
          ) VALUES (
            'episode', $1, $2, $3, $4, $5, $6, $7, 'wanted', $8, $9, $10
          ) RETURNING *
        `, [
          showId,
          episode.seasonNumber,
          episode.episodeNumber,
          episode.episodeTitle,
          episode.episodeAirDate || null, // Air date if provided, otherwise null
          tmdbId,
          `${showTitle} - S${episode.seasonNumber}E${episode.episodeNumber}`,
          user.id,
          user.email,
          notes
        ]);

        insertedEpisodes.push(episodeResult.rows[0]);
      }
      
      await client.query('COMMIT');

      logger.info(`✅ Created ${insertedEpisodes.length} episode requests for TV show: ${showTitle}`);

      // Check torrent availability AFTER transaction completes (non-blocking)
      // This runs asynchronously in the background without blocking the response
      const availabilityService = getAvailabilityService();
      if (availabilityService) {
        // Run availability checks in background without awaiting
        Promise.all(
          insertedEpisodes.map(async (episodeRecord) => {
            try {
              const episode = episodesToInsert.find(
                ep => ep.seasonNumber === episodeRecord.season_number &&
                      ep.episodeNumber === episodeRecord.episode_number
              );

              if (episode) {
                const availabilityResult = await availabilityService.checkEpisodeAvailability({
                  showTitle,
                  seasonNumber: episode.seasonNumber,
                  episodeNumber: episode.episodeNumber,
                  episodeTitle: episode.episodeTitle
                });

                // Update the database with torrent availability data
                await pool.query(`
                  UPDATE requests
                  SET torrent_count = $1, torrent_health_score = $2, torrent_last_checked = CURRENT_TIMESTAMP
                  WHERE id = $3
                `, [availabilityResult.torrentCount, availabilityResult.healthScore, episodeRecord.id]);

                logger.info(`📡 Updated torrent availability for ${showTitle} S${episode.seasonNumber}E${episode.episodeNumber}: ${availabilityResult.torrentCount} torrents, health: ${availabilityResult.healthScore}`);
              }
            } catch (error) {
              logger.error(`⚠️  Failed to check torrent availability for episode ${episodeRecord.id}:`, error);
              // Don't fail the entire operation if torrent checking fails
            }
          })
        ).catch(error => {
          logger.error('⚠️  Background torrent availability checking failed:', error);
          // Don't fail the request if background checking fails
        });
      }

      // Send user acknowledgment email immediately
      try {
        // Build image URLs if available
        const tvShowPoster = posterUrl(posterPath, 'w300');
        const tvShowBackground = backdropUrl(backdropPath, 'w780');

        // Convert episodes format for email
        const episodesBySeasonForEmail = episodesToInsert.reduce((acc, ep) => {
          if (!acc[ep.seasonNumber]) acc[ep.seasonNumber] = [];
          acc[ep.seasonNumber].push(ep.episodeNumber);
          return acc;
        }, {} as Record<number, number[]>);

        await emailService.sendTVShowRequestAcknowledgmentEmail({
          toEmail: user.email,
          toName: user.username,
          toUserId: user.id,
          toUsername: user.username,
          requestId: insertedEpisodes[0].id, // Use first episode's request ID
          tvShowId: tmdbId,
          tvShowTitle: showTitle,
          tvShowOverview: showOverview,
          tvShowPoster: tvShowPoster,
          tvShowBackground: tvShowBackground,
          tvShowRating: voteAverage,
          tvShowGenres: [], // Would need to be passed in or converted from genre_ids
          tvShowContentRating: contentRating,
          tvShowEpisodes: episodesBySeasonForEmail,
          firstAirDate: firstAirDate,
          torrentAvailability: undefined
        });
      } catch (emailError) {
        logger.error('Failed to send immediate user TV show acknowledgment email:', emailError);
        // Don't fail the request if email fails
      }

      // Send push notification to user using unified media templates
      try {
        // Build episode details string for push notification from episodesToInsert
        const episodesBySeasonForPush = episodesToInsert.reduce((acc, ep) => {
          if (!acc[ep.seasonNumber]) acc[ep.seasonNumber] = [];
          acc[ep.seasonNumber].push(ep.episodeNumber);
          return acc;
        }, {} as Record<number, number[]>);

        const episodeDetailsForPush = Object.entries(episodesBySeasonForPush)
          .map(([season, episodes]) => `S${season}: Ep ${(episodes as number[]).join(', ')}`)
          .join('; ');

        await pushNotificationService.sendMediaRequestAcknowledgmentNotification({
          mediaTitle: showTitle,
          mediaType: 'tvshow',
          mediaYear: firstAirDate ? firstAirDate.substring(0, 4) : undefined,
          mediaId: tmdbId,
          requestId: insertedEpisodes[0].id,
          userId: user.id,
          episodeDetails: episodeDetailsForPush
        }, {
          actor: {
            id: user.id,
            username: user.username,
            type: user.isAdmin ? 'admin' : 'user'
          }
        });
      } catch (pushError) {
        logger.error('Failed to send user TV show request push notification:', pushError);
        // Don't fail the request if push notification fails
      }

      // Send admin notification email immediately
      try {
        const adminUsers = await pool.query('SELECT id, email, username FROM users WHERE is_admin = true AND email IS NOT NULL');

        // Build image URLs if available (reuse from user email or rebuild)
        const adminTvShowPoster = posterUrl(posterPath, 'w300');
        const adminTvShowBackground = backdropUrl(backdropPath, 'w780');

        // Convert episodes format for email
        const episodesBySeasonForAdminEmail = episodesToInsert.reduce((acc, ep) => {
          if (!acc[ep.seasonNumber]) acc[ep.seasonNumber] = [];
          acc[ep.seasonNumber].push(ep.episodeNumber);
          return acc;
        }, {} as Record<number, number[]>);

        for (const admin of adminUsers.rows) {
          await emailService.sendAdminNewTVShowRequestEmail({
            toEmail: admin.email,
            toName: admin.username,
            toUserId: admin.id,
            toUsername: admin.username,
            adminName: admin.username,
            requestId: insertedEpisodes[0].id, // Use first episode's request ID
            tvShowId: tmdbId,
            tvShowTitle: showTitle,
            tvShowOverview: showOverview,
            tvShowPoster: adminTvShowPoster,
            tvShowBackground: adminTvShowBackground,
            tvShowRating: voteAverage,
            tvShowGenres: [], // Would need to be passed in or converted from genre_ids
            tvShowContentRating: contentRating,
            tvShowEpisodes: episodesBySeasonForAdminEmail,
            firstAirDate: firstAirDate,
            requesterName: user.username,
            requesterEmail: user.email,
            torrentAvailability: undefined
          });
        }
      } catch (emailError) {
        logger.error('Failed to send immediate admin TV show notification email:', emailError);
        // Don't fail the request if email fails
      }

      // Send admin push notification for new TV show request using unified media templates
      try {
        // Build episode details string for push notification
        const episodesBySeasonForAdminPush = episodesToInsert.reduce((acc, ep) => {
          if (!acc[ep.seasonNumber]) acc[ep.seasonNumber] = [];
          acc[ep.seasonNumber].push(ep.episodeNumber);
          return acc;
        }, {} as Record<number, number[]>);

        const adminEpisodeDetailsForPush = Object.entries(episodesBySeasonForAdminPush)
          .map(([season, episodes]) => `S${season}: Ep ${(episodes as number[]).join(', ')}`)
          .join('; ');

        await pushNotificationService.sendAdminNewMediaRequestNotification({
          mediaTitle: showTitle,
          mediaType: 'tvshow',
          mediaYear: firstAirDate ? firstAirDate.substring(0, 4) : undefined,
          mediaId: tmdbId,
          requestId: insertedEpisodes[0].id,
          userId: user.id,
          episodeDetails: adminEpisodeDetailsForPush,
          requesterName: user.username
        }, {
          actor: {
            id: user.id,
            username: user.username,
            type: user.isAdmin ? 'admin' : 'user'
          }
        });
      } catch (pushError) {
        logger.error('Failed to send admin TV show request push notification:', pushError);
        // Don't fail the request if push notification fails
      }

      // Step 5: Prepare response data in same format as GET endpoint
      const uniqueSeasons = [...new Set(episodesToInsert.map(ep => ep.seasonNumber))];
      const episodesBySeasonForResponse = episodesToInsert.reduce((acc, ep) => {
        if (!acc[ep.seasonNumber]) acc[ep.seasonNumber] = [];
        acc[ep.seasonNumber].push(ep.episodeNumber);
        return acc;
      }, {} as Record<number, number[]>);
      
      const responseData = {
        id: showId,
        tvshow: {
          id: tmdbId,
          name: showTitle,
          overview: showOverview,
          poster_path: posterPath,
          backdrop_path: backdropPath,
          first_air_date: firstAirDate,
          vote_average: voteAverage,
          genre_ids: genreIds || [],
          number_of_seasons: numberOfSeasons,
          number_of_episodes: numberOfEpisodes,
          imdb_id: imdbId,
          content_rating: contentRating,
          isAvailableOnPlex: false,
          isManualOverride: false
        },
        requestedBy: user.username,
        requestedAt: new Date(),
        status: 'wanted',
        notes: notes,
        requestedSeasons: uniqueSeasons,
        requestedEpisodes: episodesBySeasonForResponse,
        requestorEmail: user.email
      };
      
      res.status(201).json(responseData);
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    
  } catch (error) {
    logger.error('Error creating TV show request:', error);
    res.status(500).json({ error: 'Failed to create TV show request' });
  }
});

// Update TV show request status (admin only) - updates all episodes for the show
router.patch('/:id/status', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params; // This is the show ID
    const { status } = req.body;
    const user = (req as AuthenticatedRequest).user;

    if (!user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (!user.isAdmin) {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const validStatuses = ['pending', 'wanted', 'acquiring', 'available', 'rejected'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ 
        error: 'Invalid status',
        details: `Status must be one of: ${validStatuses.join(', ')}`
      });
    }

    // Update the episode requests for this show that aren't already at the
    // target status. The `IS DISTINCT FROM` predicate is load-bearing for
    // notifications: without it every call re-touched every episode row, so
    // `RETURNING`'s first row was pinned to the show's oldest episode request
    // forever. That id is what we pass as the notification's `requestId`, and a
    // value that never varies collides with the media-available cooldown —
    // silently swallowing a genuinely new "these episodes are ready" push the
    // next time the admin approves more episodes for the same show.
    // Restricting to real transitions also stops re-notifying for episodes that
    // were already available.
    const becomingAvailable = status === 'available';
    const result = await pool.query(`
      UPDATE requests
      SET status = $1,
          ${stampAvailableAtWhen('$3')}
      WHERE show_id = $2 AND content_type = 'episode'
        AND status IS DISTINCT FROM $1
      RETURNING id, show_id, season_number, episode_number, status, tmdb_id,
                (SELECT show_title FROM tv_shows WHERE id = requests.show_id) AS show_title
    `, [status, id, becomingAvailable]);

    if (result.rows.length === 0) {
      // Distinguish "no such show" from "every episode was already at this
      // status" — the latter is a no-op success, not a 404.
      const existing = await pool.query(
        `SELECT show_id FROM requests
         WHERE show_id = $1 AND content_type = 'episode'
         LIMIT 1`,
        [id]
      );

      if (existing.rows.length === 0) {
        return res.status(404).json({ error: 'TV show request not found' });
      }

      return res.json({
        id: existing.rows[0].show_id,
        status,
        episodesUpdated: 0,
        approvedAt: null,
        rejectedAt: null,
        availableAt: null,
        updatedAt: new Date()
      });
    }

    // Tell connected clients the show's episodes moved, so an admin rejecting
    // (or approving) on one device doesn't leave every other client showing the
    // request in its old bucket until a manual refresh.
    //
    // ONE event for the whole cascade, not one per episode. Fan out per row only
    // when a consumer keys off `requestId` — exactly one does (the web client's
    // useBulkProgress, which builds a per-request transfer map and gates on
    // `source === 'BulkTransfer'`, which is why bulkSearch.ts emits per episode).
    // Every other subscriber discards the payload and refetches unconditionally
    // with no debounce, so a per-episode fan-out here would turn a single admin
    // action into N refetches across ~10 components.
    //
    // `requestId` is therefore a handle, not an identity: `RETURNING` has no
    // ORDER BY, so this is an arbitrary member of the transitioned set. It is
    // NOT the id the availability email/push uses — that one is a per-recipient
    // MIN(r.id) computed below.
    //
    // `previousStatus` is deliberately omitted: this UPDATE cascades over episodes
    // that may each have been at a different status, so no single prior value is
    // truthful. No consumer reads it today.
    //
    // Metadata rides along on the UPDATE's RETURNING rather than a follow-up
    // SELECT, so a transient failure on a cosmetic lookup can't swallow the event.
    try {
      sseManager.broadcast('request:changed', {
        changeType: 'update',
        requestId: String(result.rows[0].id),
        tmdbId: result.rows[0].tmdb_id,
        newStatus: status,
        title: result.rows[0].show_title,
        contentType: 'episode',
        source: 'TVStatusPatch',
        timestamp: Date.now()
      });
    } catch (sseError) {
      // A broadcast failure must not fail the status change — the write already
      // committed, and clients still reconcile on their next fetch.
      logger.error('Failed to broadcast request:changed for TV status patch:', sseError);
    }

    // Send TV show available email notification if status is "available"
    if (becomingAvailable) {
      try {
        // Get TV show details and user information for email notifications
        const showDataResult = await pool.query(`
          SELECT
            ts.tmdb_id,
            ts.show_title,
            ts.show_overview,
            ts.poster_path,
            ts.backdrop_path,
            ts.first_air_date,
            ts.vote_average,
            ts.content_rating,
            ARRAY_AGG(DISTINCT r.season_number ORDER BY r.season_number) as seasons,
            JSON_AGG(
              JSON_BUILD_OBJECT(
                'season', r.season_number,
                'episode', r.episode_number
              ) ORDER BY r.season_number, r.episode_number
            ) as episodes,
            MIN(r.id) as first_request_id,
            u.email,
            u.username,
            u.id as user_id
          FROM tv_shows ts
          INNER JOIN requests r ON r.show_id = ts.id AND r.content_type = 'episode'
          INNER JOIN users u ON u.id = r.user_id
          WHERE ts.id = $1
            AND r.id = ANY($2::int[])
          GROUP BY ts.tmdb_id, ts.show_title, ts.show_overview, ts.poster_path,
                   ts.backdrop_path, ts.first_air_date, ts.vote_average, ts.content_rating,
                   u.email, u.username, u.id
        `, [id, result.rows.map(r => r.id)]);

        for (const showData of showDataResult.rows) {
          // Build image URLs if available
          const tvShowPoster = posterUrl(showData.poster_path, 'w300');
          const tvShowBackground = backdropUrl(showData.backdrop_path, 'w780');

          // Convert episodes format for email
          const episodesBySeasonForEmail = groupEpisodesBySeasonNumber(showData.episodes);

          await emailService.sendTVShowAvailableEmail({
            toEmail: showData.email,
            toName: showData.username,
            toUserId: showData.user_id,
            toUsername: showData.username,
            requestId: showData.first_request_id, // First episode that actually transitioned, for THIS recipient
            tvShowId: showData.tmdb_id,
            tvShowTitle: showData.show_title,
            tvShowOverview: showData.show_overview,
            tvShowPoster: tvShowPoster,
            tvShowBackground: tvShowBackground,
            tvShowRating: showData.vote_average,
            tvShowGenres: [], // Would need to be converted from genre_ids
            tvShowContentRating: showData.content_rating,
            tvShowEpisodes: episodesBySeasonForEmail,
            firstAirDate: showData.first_air_date
          });

          // Send push notification for TV show available using unified media templates
          try {
            // Build episode details string for push notification
            const episodeDetailsForPush = Object.entries(episodesBySeasonForEmail)
              .map(([season, episodes]) => `S${season}: Ep ${(episodes as number[]).join(', ')}`)
              .join('; ');

          const seasonNumbersForPush = Object.keys(episodesBySeasonForEmail)
            .map(Number)
            .filter((season) => !Number.isNaN(season));
          const singleSeasonNumber = seasonNumbersForPush.length === 1 ? seasonNumbersForPush[0] : undefined;
          const episodeNumbersForPush = singleSeasonNumber !== undefined
            ? [...(episodesBySeasonForEmail[singleSeasonNumber] || [])].sort((a, b) => a - b)
            : undefined;

            await pushNotificationService.sendMediaAvailableNotification({
              mediaTitle: showData.show_title,
              mediaType: 'tvshow',
              mediaYear: showData.first_air_date ? showData.first_air_date.substring(0, 4) : undefined,
              mediaId: showData.tmdb_id,
              requestId: showData.first_request_id,
              userId: showData.user_id,
              episodeDetails: episodeDetailsForPush,
              seasonNumber: singleSeasonNumber,
              episodeNumbers: episodeNumbersForPush
            }, {
              actor: {
                id: user.id,
                username: user.username,
                type: user.isAdmin ? 'admin' : 'user'
              }
            });
          } catch (pushError) {
            logger.error('Failed to send TV show available push notification:', pushError);
            // Don't fail the request if push notification fails
          }
        }
      } catch (emailError) {
        logger.error('Failed to send TV show available email notifications:', emailError);
        // Don't fail the request if email fails
      }
    }

    // Return aggregated response
    const updatedEpisodes = result.rows;
    const firstEpisode = updatedEpisodes[0];

    res.json({
      id: firstEpisode.show_id,
      status: status,
      episodesUpdated: updatedEpisodes.length,
      approvedAt: null, // Not available in unified schema
      rejectedAt: null, // Not available in unified schema
      availableAt: null, // Not available in unified schema
      updatedAt: new Date()
    });
  } catch (error) {
    logger.error('Error updating TV show request status:', error);
    res.status(500).json({ error: 'Failed to update TV show request status' });
  }
});

// Update TV show request (e.g., modify requested episodes)
router.patch('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params; // This is the show ID
    const { requestedEpisodes, notes } = req.body;
    const user = (req as AuthenticatedRequest).user;

    if (!user || !user.id) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Check if show exists and user has episodes for it
    const existingEpisodesResult = await pool.query(`
      SELECT DISTINCT user_id FROM requests 
      WHERE show_id = $1 AND content_type = 'episode'
    `, [id]);

    if (existingEpisodesResult.rows.length === 0) {
      return res.status(404).json({ error: 'TV show request not found' });
    }

    // Check if user has permission (owns episodes or is admin)
    const userHasEpisodes = existingEpisodesResult.rows.some(row => row.user_id === user.id);
    if (!userHasEpisodes && !user.isAdmin) {
      return res.status(403).json({ error: 'Permission denied' });
    }

    // If only updating notes, update all user's episodes for this show
    if (notes !== undefined && requestedEpisodes === undefined) {
      const result = await pool.query(`
        UPDATE requests 
        SET notes = $1
        WHERE show_id = $2 AND content_type = 'episode' AND user_id = $3
        RETURNING *
      `, [notes, id, user.id]);
      
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'No episodes found to update' });
      }
      
      // Return success response
      return res.json({ 
        message: 'Notes updated successfully',
        episodesUpdated: result.rows.length
      });
    }

    // For episode modifications, this is more complex and requires transaction
    if (requestedEpisodes !== undefined) {
      return res.status(501).json({ 
        error: 'Episode modification not yet implemented',
        details: 'Modifying specific episodes requires complex transaction handling. Please delete and recreate the request for now.'
      });
    }

    return res.status(400).json({ error: 'No valid updates provided' });

  } catch (error) {
    logger.error('Error updating TV show request:', error);
    res.status(500).json({ error: 'Failed to update TV show request' });
  }
});

// Delete individual episode request
router.delete('/episodes/:requestId', authenticateToken, async (req, res) => {
  try {
    const { requestId } = req.params;
    const user = (req as AuthenticatedRequest).user;

    if (!user || !user.id) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Check if this request exists and belongs to the user
    const requestCheck = await pool.query(`
      SELECT id, user_id, content_type
      FROM requests
      WHERE id = $1
    `, [requestId]);

    if (requestCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Episode request not found' });
    }

    const request = requestCheck.rows[0];

    // Verify ownership (user can only delete their own requests, or admin can delete any)
    if (request.user_id !== user.id && !user.isAdmin) {
      return res.status(403).json({ error: 'Permission denied' });
    }

    // Verify it's an episode request
    if (request.content_type !== 'episode') {
      return res.status(400).json({ error: 'This endpoint is only for episode requests' });
    }

    // Delete the episode request
    const deleted = await pool.query(`
      DELETE FROM requests
      WHERE id = $1
      RETURNING status, putio_transfer_id
    `, [requestId]);
    await releaseInFlightTransfers(deleted.rows);

    res.json({
      message: 'Episode request deleted successfully',
      requestId: requestId
    });
  } catch (error) {
    logger.error('Error deleting episode request:', error);
    res.status(500).json({ error: 'Failed to delete episode request' });
  }
});

// Delete TV show request (deletes all episodes for this show by this user)
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params; // This is the show ID
    const user = (req as AuthenticatedRequest).user;

    if (!user || !user.id) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Check if user has episode requests for this show
    const episodeCheck = await pool.query(`
      SELECT COUNT(*) as count
      FROM requests
      WHERE show_id = $1 AND content_type = 'episode' AND user_id = $2
    `, [id, user.id]);

    const episodeCount = parseInt(episodeCheck.rows[0].count);

    if (episodeCount === 0) {
      return res.status(404).json({ error: 'No TV show requests found for this user' });
    }

    // Delete all episode requests for this show by this user
    const deleted = await pool.query(`
      DELETE FROM requests 
      WHERE show_id = $1 AND content_type = 'episode' AND user_id = $2
      RETURNING status, putio_transfer_id
    `, [id, user.id]);
    await releaseInFlightTransfers(deleted.rows);

    res.json({
      message: 'TV show request deleted successfully',
      episodesDeleted: episodeCount
    });
  } catch (error) {
    logger.error('Error deleting TV show request:', error);
    res.status(500).json({ error: 'Failed to delete TV show request' });
  }
});

// Download episode via Put.io (admin only)
router.post('/episodes/:requestId/download', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { requestId } = req.params;
    const { magnetUri } = req.body;

    if (!magnetUri) {
      return res.status(400).json({ error: 'Magnet URI is required' });
    }

    // Check if request exists and is in 'wanted' status
    const requestResult = await pool.query(
      'SELECT id, status, title, season_number, episode_number FROM requests WHERE id = $1 AND content_type = $2',
      [requestId, 'episode']
    );

    if (requestResult.rows.length === 0) {
      return res.status(404).json({ error: 'Episode request not found' });
    }

    const request = requestResult.rows[0];
    if (request.status !== 'wanted') {
      return res.status(400).json({
        error: `Cannot start download. Request status is '${request.status}', expected 'wanted'`
      });
    }

    try {
      const transferUrl = magnetUri;

      // Check if this is a Jackett URL and handle it specially
      const jackettConfig = await settingsService.getJackettConfig();
      const isJackettUrl = jackettConfig.url && magnetUri.startsWith(jackettConfig.url);

      if (isJackettUrl) {
        logger.info('Detected Jackett URL for episode, downloading torrent file first...');

        // Download the torrent file from Jackett
        const torrentResponse = await fetch(magnetUri, {
          signal: AbortSignal.timeout(30000) // 30 second timeout
        });

        if (!torrentResponse.ok) {
          throw new Error(`Failed to download torrent from Jackett: ${torrentResponse.status}`);
        }

        const torrentBuffer = Buffer.from(await torrentResponse.arrayBuffer());

        // Use Put.io's file upload method instead of URL method
        const transfer = await putioService.addTransferFromBuffer(torrentBuffer, `episode-${requestId}.torrent`);

        // Update request status to 'acquiring' and save transfer info
        // Guard against persisting a name that isn't a real string (this code
        // path always has a real transfer object from addTransferFromBuffer).
        const bufferTransferName = typeof transfer.name === 'string' && transfer.name.trim().length > 0
          ? transfer.name
          : null;
        await pool.query(`
          UPDATE requests
          SET
            status = 'acquiring',
            putio_transfer_id = $2,
            putio_transfer_status = $3,
            putio_transfer_progress = $4,
            putio_transfer_name = COALESCE($5, putio_transfer_name),
            putio_transfer_added_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [requestId, transfer.id, transfer.status, normalizeProgress(transfer.percent_done) || 0, bufferTransferName]);

        logger.info(`Started download for episode request ${requestId}: "${request.title}" (Transfer ID: ${transfer.id})`);

        // Broadcast SSE event for immediate UI update
        sseManager.broadcast('transfer:progress', {
          requestId: requestId,
          title: request.title,
          transferId: transfer.id,
          status: transfer.status,
          progress: normalizeProgress(transfer.percent_done) || 0,
          completionProgress: null,
          speed: transfer.down_speed || 0,
          eta: null,
          timestamp: Date.now()
        });

        return res.json({
          message: 'Download started successfully',
          transfer: {
            id: transfer.id,
            status: transfer.status,
            progress: normalizeProgress(transfer.percent_done) || 0
          }
        });
      }

      // For magnet links or other direct URLs, use the normal method
      const transfer = await putioService.addTransfer(transferUrl);

      // Update request status to 'acquiring' and save transfer info
      const magnetTransferName = typeof transfer.name === 'string' && transfer.name.trim().length > 0
        ? transfer.name
        : null;
      await pool.query(`
        UPDATE requests
        SET
          status = 'acquiring',
          putio_transfer_id = $2,
          putio_transfer_status = $3,
          putio_transfer_progress = $4,
          putio_transfer_name = COALESCE($5, putio_transfer_name),
          putio_transfer_added_at = CURRENT_TIMESTAMP
        WHERE id = $1
      `, [requestId, transfer.id, transfer.status, normalizeProgress(transfer.percent_done) || 0, magnetTransferName]);

      logger.info(`Started download for episode request ${requestId}: "${request.title}" (Transfer ID: ${transfer.id})`);

      // Broadcast SSE event for immediate UI update
      sseManager.broadcast('transfer:progress', {
        requestId: requestId,
        title: request.title,
        transferId: transfer.id,
        status: transfer.status,
        progress: normalizeProgress(transfer.percent_done) || 0,
        completionProgress: null,
        speed: transfer.down_speed || 0,
        eta: null,
        timestamp: Date.now()
      });

      res.json({
        message: 'Download started successfully',
        transfer: {
          id: transfer.id,
          status: transfer.status,
          progress: normalizeProgress(transfer.percent_done) || 0
        }
      });
    } catch (putioError) {
      // Handle the case where transfer already exists
      if (putioError instanceof PutioTransferAlreadyExistsError) {
        logger.info(`Transfer already exists for episode request ${requestId}: "${request.title}" (Existing Transfer ID: ${putioError.existingTransferId})`);

        // Get the existing transfer info
        try {
          const existingTransfer = await putioService.getTransfer(putioError.existingTransferId);
          if (existingTransfer) {
            // Update request status to 'acquiring' and save existing transfer info
            const existingTransferName = typeof existingTransfer.name === 'string' && existingTransfer.name.trim().length > 0
              ? existingTransfer.name
              : null;
            await pool.query(`
              UPDATE requests
              SET
                status = 'acquiring',
                putio_transfer_id = $2,
                putio_transfer_status = $3,
                putio_transfer_progress = $4,
                putio_transfer_name = COALESCE($5, putio_transfer_name),
                putio_transfer_added_at = CURRENT_TIMESTAMP
              WHERE id = $1
            `, [requestId, existingTransfer.id, existingTransfer.status, normalizeProgress(existingTransfer.percent_done) || 0, existingTransferName]);

            // Broadcast SSE event for immediate UI update
            sseManager.broadcast('transfer:progress', {
              requestId: requestId,
              title: request.title,
              transferId: existingTransfer.id,
              status: existingTransfer.status,
              progress: normalizeProgress(existingTransfer.percent_done) || 0,
              completionProgress: existingTransfer.completion_percent == null
                ? null
                : normalizeProgress(existingTransfer.completion_percent),
              speed: existingTransfer.down_speed || 0,
              eta: null,
              timestamp: Date.now()
            });

            return res.json({
              message: 'Download already in progress',
              transfer: {
                id: existingTransfer.id,
                status: existingTransfer.status,
                progress: normalizeProgress(existingTransfer.percent_done) || 0
              }
            });
          }
        } catch (transferError) {
          logger.error('Error fetching existing transfer:', transferError);
        }

        // If we can't get the existing transfer, just mark as acquiring with the known ID.
        // No transfer object is in scope here (getTransfer failed above), so there is no
        // name to persist — pass null; COALESCE leaves any existing name untouched.
        //
        // putio_transfer_status MUST be reset here. A request that was available
        // once and moved back to 'wanted' keeps putio_transfer_status = 'COMPLETED'
        // (only the admin cancel route clears it), so without this the row lands as
        // 'acquiring' + 'COMPLETED' — arm 2 of IN_FLIGHT_TRANSFER_PREDICATE selects
        // it, the poller treats it as already-done, and the uncorrelated degraded arm
        // of shouldFlipToAvailable flips it to 'available' on the very next tick while
        // put.io is still at 3%.
        //
        // 'DOWNLOADING', not NULL: `putio_transfer_status NOT IN ('COMPLETED', ...)`
        // evaluates to NULL for a NULL column, so a NULL here fails BOTH predicate
        // arms and the row becomes invisible to the poller forever.
        await pool.query(`
          UPDATE requests
          SET
            status = 'acquiring',
            putio_transfer_id = $2,
            putio_transfer_status = 'DOWNLOADING',
            putio_transfer_name = COALESCE($3, putio_transfer_name),
            putio_transfer_added_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [requestId, putioError.existingTransferId, null]);

        return res.json({
          message: 'Download already in progress',
          transfer: {
            id: putioError.existingTransferId,
            status: 'DOWNLOADING',
            progress: 0
          }
        });
      }

      logger.error('Error starting put.io transfer for episode:', putioError);
      return res.status(500).json({
        error: 'Failed to start download',
        details: putioError instanceof Error ? putioError.message : 'Unknown error'
      });
    }
  } catch (error) {
    logger.error('Error starting episode download:', error);
    return res.status(500).json({ error: 'Failed to start episode download' });
  }
});

export default router;
