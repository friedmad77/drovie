import { Router } from 'express';
import { pool } from '../../../shared/database/db';
import { MovieRequest } from '../../../shared/types/index';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import putioService, { PutioTransferAlreadyExistsError } from '../../external-services/services/putioService';
import { releaseInFlightTransfers } from '../../external-services/services/putioTransferRelease';
import { plexMissingSql } from '../../external-services/services/plexMissing';
import settingsService from '../../admin/services/settingsService';
import emailService from '../../admin/services/emailService';
import pushNotificationService from '../../external-services/services/pushNotificationService';
import { getAvailabilityService, TorrentSearchNotConfiguredError } from '../services/availabilityService';
import auditLogService from '../../admin/services/auditLogService';
import { extractYearFromRequest } from '../../../shared/utils/dateUtils';
import { STAMP_AVAILABLE_AT, stampAvailableAtWhen } from '../../../shared/utils/requestSql';
import { normalizeProgress } from '../../../shared/utils/progressNormalization';
import { createServiceLogger } from '../../../utils/logger';
import { sseManager } from '../../../shared/services/sseManager';
import { transferStateTracker } from '../../external-services/services/transferStateTracker';
import fanartService from '../../external-services/services/fanartService';
import { posterUrl, backdropUrl } from '../../../shared/tmdb/imageUrls';
import { syncScreenerFlag } from '../../torrents/utils/screenerFlag';
import { getGenreNames as sharedGetGenreNames } from '../../../shared/utils/tmdbGenres';

const logger = createServiceLogger('Requests');

// Helper function to categorize Put.io errors for better user feedback
function categorizePutioError(error: Error): { status: number, message: string, details: string } {
  const message = error.message.toLowerCase();
  
  if (message.includes('oauth token not configured') || message.includes('not configured')) {
    return {
      status: 503,
      message: 'Put.io service not configured',
      details: 'Put.io OAuth token is missing or invalid. Please check the admin settings.'
    };
  }
  
  if (message.includes('network connection failed') || message.includes('fetch failed')) {
    return {
      status: 503,
      message: 'Put.io service unreachable',
      details: 'Cannot connect to Put.io servers. Please try again later.'
    };
  }
  
  if (message.includes('timeout') || message.includes('aborted')) {
    return {
      status: 408,
      message: 'Put.io service timeout',
      details: 'Put.io servers are not responding. Please try again.'
    };
  }
  
  if (message.includes('invalid response') || message.includes('json')) {
    return {
      status: 502,
      message: 'Put.io service error',
      details: 'Put.io returned an invalid response. Service may be experiencing issues.'
    };
  }
  
  if (message.includes('authentication') || message.includes('unauthorized')) {
    return {
      status: 503,
      message: 'Put.io authentication failed',
      details: 'Put.io OAuth token is invalid or expired. Please reconfigure the service.'
    };
  }
  
  // Default to generic service error
  return {
    status: 503,
    message: 'Put.io service error',
    details: error.message || 'An unexpected error occurred with Put.io service'
  };
}

const router = Router();

// TMDB Genre mapping for email display
// Genre id -> name lives in shared/utils/tmdbGenres.ts; this file used to carry
// its own copy of the map. Kept as a thin async wrapper so the ~4 `await
// getGenreNames(...)` call sites below don't all need touching.
async function getGenreNames(genreIds: number[]): Promise<string[]> {
  return sharedGetGenreNames(genreIds);
}

// Helper function to download torrent file from Jackett and return buffer
async function downloadTorrentFromJackett(jackettUrl: string): Promise<Buffer> {
  try {
    logger.info('Downloading torrent file from Jackett:', jackettUrl);
    
    const response = await fetch(jackettUrl, {
      signal: AbortSignal.timeout(30000) // 30 second timeout
    });

    if (!response.ok) {
      throw new Error(`Failed to download torrent from Jackett: ${response.status}`);
    }

    const torrentBuffer = await response.arrayBuffer();
    return Buffer.from(torrentBuffer);
  } catch (error) {
    logger.error('Error downloading torrent from Jackett:', error);
    throw new Error(`Failed to download torrent file: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

// Get all requests
router.get('/', authenticateToken, async (req: AuthenticatedRequest, res) => {
  // Read the caller's id defensively so unauthenticated requests (callerId=0)
  // simply return isFollowedByMe=false for all rows without changing auth behaviour.
  // authenticateToken is already applied above, so req.user will be set for
  // authenticated callers; ?? 0 is the safe fallback.
  const callerId = req.user?.id ?? 0;
  try {
    const result = await pool.query(`
      SELECT
        r.id,
        r.user_id,
        r.tmdb_id,
        r.title,
        r.overview,
        r.poster_path,
        r.year,
        to_char(r.release_date, 'YYYY-MM-DD') AS release_date,
        r.vote_average,
        r.genre_ids,
        r.content_rating,
        r.imdb_id,
        r.rotten_tomatoes_critics,
        r.rotten_tomatoes_audience,
        r.popularity,
        r.requested_at,
        r.status,
        r.notes,
        r.rejection_reason,
        r.putio_transfer_id,
        r.putio_transfer_status,
        r.putio_transfer_progress,
        r.putio_transfer_speed,
        r.putio_transfer_eta,
        r.putio_transfer_added_at,
        r.putio_transfer_completed_at,
        r.notification_sent,
        r.notification_sent_at,
        r.archived_at,
        r.torrent_count,
        r.torrent_best_quality,
        r.torrent_best_seeders,
        r.torrent_health_score,
        r.torrent_last_checked,
        r.content_type,
        r.season_number,
        r.episode_number,
        r.show_id,
        r.is_screener,
        ts.poster_path as tv_poster_path,
        ts.show_title,
        u.username,
        EXISTS (
          SELECT 1 FROM request_follows f
          WHERE f.content_type = 'movie' AND f.media_id = r.tmdb_id AND f.follower_user_id = $1
        ) AS is_followed_by_me,
        (
          SELECT COUNT(*) FROM request_follows f
          WHERE f.content_type = 'movie' AND f.media_id = r.tmdb_id
        ) AS follower_count
      FROM requests r
      LEFT JOIN users u ON r.user_id = u.id
      LEFT JOIN tv_shows ts ON r.show_id = ts.id
      WHERE r.content_type IS NULL OR r.content_type = 'movie'
      ORDER BY r.requested_at DESC
    `, [callerId]);

    const requests: MovieRequest[] = result.rows.map(row => ({
      id: row.id,
      movie: {
        id: row.tmdb_id,
        title: row.title,
        overview: row.overview,
        poster_path: row.tv_poster_path || row.poster_path,
        release_date: row.release_date || (row.year ? `${row.year}-01-01` : ''),
        vote_average: row.vote_average || 0,
        genre_ids: typeof row.genre_ids === 'string' ? JSON.parse(row.genre_ids) : (row.genre_ids || []),
        content_rating: row.content_rating,
        imdb_id: row.imdb_id,
        rotten_tomatoes: (row.rotten_tomatoes_critics !== null || row.rotten_tomatoes_audience !== null) ? {
          critics_score: row.rotten_tomatoes_critics,
          audience_score: row.rotten_tomatoes_audience
        } : undefined,
        popularity: row.popularity
      },
      requestedBy: row.username || row.user_id,
      requestedAt: row.requested_at,
      status: row.status,
      notes: row.notes,
      rejectionReason: row.rejection_reason,
      // Put.io transfer data
      putioTransferId: row.putio_transfer_id,
      putioTransferStatus: row.putio_transfer_status,
      putioTransferProgress: row.putio_transfer_progress,
      putioTransferSpeed: row.putio_transfer_speed,
      putioTransferEta: row.putio_transfer_eta,
      putioTransferAddedAt: row.putio_transfer_added_at,
      putioTransferCompletedAt: row.putio_transfer_completed_at,
      // Notification and archiving fields
      notificationSent: row.notification_sent,
      notificationSentAt: row.notification_sent_at,
      archivedAt: row.archived_at,
      // Torrent availability data - set when availability check was performed (including 0-count results)
      torrentAvailability: (row.torrent_last_checked !== null) ? {
        count: row.torrent_count || 0,
        bestQuality: row.torrent_best_quality,
        bestSeeders: row.torrent_best_seeders || 0,
        healthScore: row.torrent_health_score || 0,
        lastChecked: row.torrent_last_checked
      } : undefined,
      // Follow fields: does the caller follow this title, and how many users total follow it
      isFollowedByMe: row.is_followed_by_me === true,
      followerCount: Number(row.follower_count ?? 0),
      // Screener quality flag (admin-set or auto-detected from torrent title)
      isScreener: row.is_screener === true,
    }));

    logger.info(`Fetched ${requests.length} requests (${requests.filter(r => r.torrentAvailability).length} with torrent data)`);

    res.json(requests);
  } catch (error) {
    logger.error('Error fetching requests:', error);
    return res.status(500).json({ error: 'Failed to fetch requests' });
  }
});

// Create new request with torrent availability check
router.post('/', authenticateToken, async (req: AuthenticatedRequest, res) => {
  const { movie, notes, checkAvailability = true } = req.body;
  const requestedBy = req.user!.username;

  if (!movie) {
    return res.status(400).json({ error: 'Movie is required' });
  }

  try {
    // Check if movie is already requested (excluding rejected and archived requests)
    const existingRequest = await pool.query(
      'SELECT id FROM requests WHERE tmdb_id = $1 AND status != $2 AND archived_at IS NULL',
      [movie.id, 'rejected']
    );

    if (existingRequest.rows.length > 0) {
      return res.status(409).json({ error: 'This movie has already been requested' });
    }

    // Extract year for various validations and database storage
    const extractedYear = extractYearFromRequest(movie);

    // Insert request using movie data from frontend (already fresh from details page)
    const requestResult = await pool.query(`
      INSERT INTO requests (
        tmdb_id, title, overview, poster_path, backdrop_path, year, release_date,
        vote_average, genre_ids, content_rating, imdb_id,
        rotten_tomatoes_critics, rotten_tomatoes_audience, popularity,
        user_id, notes, status, requested_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, 'wanted', CURRENT_TIMESTAMP)
      RETURNING *
    `, [
      movie.id, movie.title, movie.overview, movie.poster_path,
      movie.backdrop_path,
      extractedYear,
      movie.release_date || null,
      movie.vote_average || 0, JSON.stringify(movie.genre_ids || []),
      movie.content_rating, movie.imdb_id,
      movie.rotten_tomatoes?.critics_score, movie.rotten_tomatoes?.audience_score, movie.popularity,
      req.user!.id, notes
    ]);

    const newRequest: MovieRequest = {
      id: requestResult.rows[0].id,
      movie,
      requestedBy,
      requestedAt: requestResult.rows[0].requested_at,
      status: requestResult.rows[0].status,
      notes: requestResult.rows[0].notes
    };

    // Check torrent availability if requested. Without Jackett there is nothing
    // to search, so leave it null: clients show "torrent search isn't set up"
    // instead of a made-up "no torrents found".
    let torrentAvailability = null;
    if (checkAvailability && await settingsService.isJackettConfigured()) {
      try {
        const availabilityService = getAvailabilityService();
        if (availabilityService) {
          logger.info(`[RequestCreation] Checking torrent availability for "${movie.title}"`);
          // Silent: the "New Request" admin email already covers the at-creation notification.
          const availability = await availabilityService.manualCheck(parseInt(newRequest.id), true);
          torrentAvailability = {
            count: availability.torrentCount,
            healthScore: availability.healthScore,
            bestQuality: availability.bestQuality,
            bestSeeders: availability.bestSeeders,
            lastChecked: new Date()
          };
          logger.info(`[RequestCreation] Availability check completed for "${movie.title}":`, torrentAvailability);
        } else {
          logger.warn('[RequestCreation] Availability service not available');
          // Provide default availability data when service is not available
          torrentAvailability = {
            count: 0,
            healthScore: 0,
            bestQuality: null,
            bestSeeders: 0,
            lastChecked: new Date()
          };
        }
      } catch (availabilityError) {
        logger.error('[RequestCreation] Error checking availability:', availabilityError);
        // Provide default availability data when check fails
        torrentAvailability = {
          count: 0,
          healthScore: 0,
          bestQuality: null,
          bestSeeders: 0,
          lastChecked: new Date()
        };
      }
    }

    // Prepare shared email data (used by both user and admin emails)
    const moviePoster = posterUrl(movie.poster_path, 'w300');
    const genreNames = movie.genre_ids ? await getGenreNames(movie.genre_ids) : undefined;

    // Fetch clearLogo and background images for rich email templates
    let movieClearLogo: string | undefined;
    let movieBackground: string | undefined;

    try {
      const fanartImages = await fanartService.getMovieImages(movie.id);
      if (fanartImages) {
        movieClearLogo = fanartImages.clearLogo || undefined;
        movieBackground = fanartImages.background || undefined;
      }

      // Fallback to TMDB backdrop if no Fanart.tv background
      if (!movieBackground && movie.backdrop_path) {
        movieBackground = backdropUrl(movie.backdrop_path, 'w780');
      }
    } catch (imageError) {
      logger.serviceDebug('requests', `Failed to fetch images for email: ${imageError}`);
      // Continue without images - email will still work
    }

    // Send acknowledgment email to user immediately
    try {
      if (req.user?.email) {
        await emailService.sendUserRequestAcknowledgmentEmail({
          toEmail: req.user.email,
          toName: req.user.username,
          toUserId: req.user.id,
          toUsername: req.user.username,
          requestId: parseInt(newRequest.id.toString(), 10),
          movieId: movie.id, // TMDB movie ID for correct URL linking
          movieTitle: movie.title,
          movieYear: extractedYear?.toString(),
          movieOverview: movie.overview,
          moviePoster,
          movieRating: movie.vote_average,
          movieGenres: genreNames,
          movieContentRating: movie.content_rating,
          movieBackground,
          movieClearLogo,
          torrentAvailability: torrentAvailability ? {
            count: torrentAvailability.count,
            healthScore: torrentAvailability.healthScore,
            bestQuality: torrentAvailability.bestQuality,
            bestSeeders: torrentAvailability.bestSeeders
          } : undefined
        });

        // Send push notification
        await pushNotificationService.sendMediaRequestAcknowledgmentNotification({
          mediaTitle: movie.title,
          mediaType: 'movie',
          mediaYear: extractedYear?.toString(),
          mediaId: movie.id, // TMDB ID for correct movie details page URL
          requestId: parseInt(newRequest.id.toString(), 10),
          userId: req.user.id
        }, {
          actor: {
            id: req.user.id,
            username: req.user.username,
            type: req.user.isAdmin ? 'admin' : 'user'
          }
        });
      }
    } catch (emailError) {
      logger.error('Failed to send immediate user acknowledgment email:', emailError);
      // Don't fail the request if email fails
    }

    // Send admin notification email immediately
    try {
      const adminUsers = await pool.query('SELECT id, email, username FROM users WHERE is_admin = true AND email IS NOT NULL');
      const appUrlSetting = await settingsService.getSetting('email_app_url');
      const appUrl = appUrlSetting?.value || process.env.APP_URL || 'http://localhost:3000';

      for (const admin of adminUsers.rows) {
        await emailService.sendAdminNewRequestEmail({
          toEmail: admin.email,
          toName: admin.username,
          toUserId: admin.id,
          toUsername: admin.username,
          adminName: admin.username,
          requestId: parseInt(newRequest.id.toString(), 10),
          movieId: movie.id, // TMDB movie ID for correct URL linking
          movieTitle: movie.title,
          movieYear: extractedYear?.toString(),
          movieOverview: movie.overview,
          moviePoster,
          movieRating: movie.vote_average,
          movieGenres: genreNames,
          movieContentRating: movie.content_rating,
          movieBackground,
          movieClearLogo,
          appUrl,
          requesterName: req.user?.username || 'Unknown User',
          requesterEmail: req.user?.email || 'Unknown Email',
          torrentAvailability: torrentAvailability ? {
            count: torrentAvailability.count,
            healthScore: torrentAvailability.healthScore,
            bestQuality: torrentAvailability.bestQuality,
            bestSeeders: torrentAvailability.bestSeeders
          } : undefined
        });
      }

      // Send push notification to admins
      await pushNotificationService.sendAdminNewMediaRequestNotification({
        mediaTitle: movie.title,
        mediaType: 'movie',
        mediaYear: movie.release_date ? movie.release_date.split('-')[0] : undefined,
        mediaId: movie.id, // TMDB ID for correct movie details page URL
        requestId: parseInt(newRequest.id.toString(), 10),
        userId: req.user!.id,
        requesterName: req.user!.username
      }, {
        actor: {
          id: req.user!.id,
          username: req.user!.username,
          type: req.user!.isAdmin ? 'admin' : 'user'
        }
      });
    } catch (emailError) {
      logger.error('Failed to send immediate admin notification email:', emailError);
      // Don't fail the request if email fails
    }

    // Return response with availability data
    const response = {
      ...newRequest,
      ...(checkAvailability && { torrentAvailability })
    };

    // Log movie request event
    const requestContext = auditLogService.extractRequestContext(req);
    await auditLogService.logEventDirect({
      user_id: req.user!.id,
      username: req.user!.username,
      event_type: 'movie_request',
      event_category: 'content',
      event_data: {
        movie_id: movie.id,
        movie_title: movie.title,
        movie_year: movie.year,
        request_id: newRequest.id,
        check_availability: !!checkAvailability
      },
      ...requestContext
    });

    res.status(201).json(response);
  } catch (error) {
    logger.error('Error creating request:', error);
    return res.status(500).json({ error: 'Failed to create request' });
  }
});

// Update request status
router.patch('/:id/status', authenticateToken, async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const { status, rejectionReason } = req.body;

  if (!['wanted', 'acquiring', 'available', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  // Validate rejection reason when status is rejected
  if (status === 'rejected' && req.user?.isAdmin && (!rejectionReason || typeof rejectionReason !== 'string' || rejectionReason.trim().length === 0)) {
    return res.status(400).json({ error: 'Rejection reason is required when rejecting a request' });
  }

  try {
    // Check if request exists and get the owner and current status
    const existingRequest = await pool.query(
      'SELECT r.status, r.title, r.release_date, r.year, u.username FROM requests r JOIN users u ON r.user_id = u.id WHERE r.id = $1',
      [id]
    );

    if (existingRequest.rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    const request = existingRequest.rows[0];
    const requestOwner = request.username;
    const currentStatus = request.status;
    
    // Users can only cancel (reject) their own requests
    // Admins can change any status
    if (!req.user?.isAdmin) {
      if (status !== 'rejected') {
        return res.status(403).json({ error: 'Only admins can approve or set other statuses' });
      }
      if (req.user?.username !== requestOwner) {
        return res.status(403).json({ error: 'You can only cancel your own requests' });
      }
    }

    const becomingAvailable = status === 'available';
    const result = await pool.query(`
      UPDATE requests
      SET status = $1,
          rejection_reason = $3,
          ${stampAvailableAtWhen('$4')}
      WHERE id = $2
      RETURNING *
    `, [status, id, status === 'rejected' ? rejectionReason?.trim() : null, becomingAvailable]);

    // Send email notification if status changed to 'available'
    if (currentStatus !== 'available' && becomingAvailable) {
      try {
        // Get user email for notification
        const userQuery = await pool.query(
          'SELECT id, email, username FROM users WHERE username = $1 AND email IS NOT NULL',
          [requestOwner]
        );
        
        if (userQuery.rows.length > 0) {
          const user = userQuery.rows[0];
          const appUrlSetting = await settingsService.getSetting('email_app_url');
          const plexUrl = appUrlSetting?.value || process.env.APP_URL || 'http://localhost:3000';
          
          // Get complete movie data for rich email
          const movieQuery = await pool.query(
            'SELECT tmdb_id, poster_path, overview, vote_average, genre_ids, content_rating FROM requests WHERE id = $1',
            [id]
          );
          
          const movieData = movieQuery.rows[0];
          const moviePoster = posterUrl(movieData?.poster_path, 'w300');

          const genreNames = movieData?.genre_ids ? await getGenreNames(movieData.genre_ids) : undefined;

          await emailService.sendMovieAvailableEmail({
            toEmail: user.email,
            toName: user.username,
            toUserId: user.id,
            toUsername: user.username,
            requestId: parseInt(id, 10),
            movieId: movieData?.tmdb_id, // TMDB movie ID for correct URL linking
            movieTitle: request.title,
            movieYear: extractYearFromRequest(request)?.toString(),
            movieOverview: movieData?.overview,
            moviePoster: moviePoster,
            movieRating: movieData?.vote_average,
            movieGenres: genreNames,
            movieContentRating: movieData?.content_rating,
            plexUrl
          });

          // Send push notification
          await pushNotificationService.sendMediaAvailableNotification({
            mediaTitle: request.title,
            mediaType: 'movie',
            mediaYear: extractYearFromRequest(request)?.toString(),
            mediaId: movieData?.tmdb_id, // TMDB ID for correct movie details page URL
            requestId: parseInt(id, 10),
            userId: user.id
          }, {
            actor: {
              id: req.user!.id,
              username: req.user!.username,
              type: req.user!.isAdmin ? 'admin' : 'user'
            }
          });
          
          logger.info(`📧 Queued movie available email for ${user.email}: "${request.title}" (manual status update)`);
        }
      } catch (emailError) {
        logger.error('Failed to queue movie available email:', emailError);
        // Don't fail the request if email fails
      }
    }

    // Send email notification if status changed to 'rejected' and admin provided a reason
    if (currentStatus !== 'rejected' && status === 'rejected' && req.user?.isAdmin && rejectionReason) {
      try {
        // Get user email for notification
        const userQuery = await pool.query(
          'SELECT id, email, username FROM users WHERE username = $1 AND email IS NOT NULL',
          [requestOwner]
        );
        
        if (userQuery.rows.length > 0) {
          const user = userQuery.rows[0];
          const appUrlSetting = await settingsService.getSetting('email_app_url');
          const plexUrl = appUrlSetting?.value || process.env.APP_URL || 'http://localhost:3000';
          
          // Get complete movie data for rich email
          const movieQuery = await pool.query(
            'SELECT tmdb_id, poster_path, backdrop_path, overview, vote_average, genre_ids, content_rating FROM requests WHERE id = $1',
            [id]
          );

          const movieData = movieQuery.rows[0];
          const moviePoster = posterUrl(movieData?.poster_path, 'w300');

          const genreNames = movieData?.genre_ids ? await getGenreNames(movieData.genre_ids) : undefined;

          // Fetch clearLogo and background images for rich email templates
          let movieClearLogo: string | undefined;
          let movieBackground: string | undefined;

          try {
            if (movieData?.tmdb_id) {
              const fanartImages = await fanartService.getMovieImages(movieData.tmdb_id);
              if (fanartImages) {
                movieClearLogo = fanartImages.clearLogo || undefined;
                movieBackground = fanartImages.background || undefined;
              }
            }

            // Fallback to TMDB backdrop if no Fanart.tv background
            if (!movieBackground && movieData?.backdrop_path) {
              movieBackground = backdropUrl(movieData.backdrop_path, 'w780');
            }
          } catch (imageError) {
            logger.serviceDebug('requests', `Failed to fetch images for rejection email: ${imageError}`);
            // Continue without images - email will still work
          }

          await emailService.sendMovieRejectedEmail({
            toEmail: user.email,
            toName: user.username,
            toUserId: user.id,
            toUsername: user.username,
            requestId: parseInt(id, 10),
            movieId: movieData?.tmdb_id,
            movieTitle: request.title,
            movieYear: extractYearFromRequest(request)?.toString(),
            movieOverview: movieData?.overview,
            moviePoster: moviePoster,
            movieRating: movieData?.vote_average,
            movieGenres: genreNames,
            movieContentRating: movieData?.content_rating,
            movieBackground,
            movieClearLogo,
            rejectionReason: rejectionReason.trim(),
            plexUrl
          });

          // Send push notification for rejection
          await pushNotificationService.sendMovieRejectedNotification({
            movieTitle: request.title,
            movieYear: extractYearFromRequest(request)?.toString(),
            movieId: movieData?.tmdb_id,
            requestId: parseInt(id, 10),
            userId: user.id,
            rejectionReason: rejectionReason.trim()
          });
          
          logger.info(`📧 Queued movie rejected email for ${user.email}: "${request.title}" (admin rejection)`);
        }
      } catch (emailError) {
        logger.error('Failed to queue movie rejected email:', emailError);
        // Don't fail the request if email fails
      }
    }

    res.json({ message: 'Status updated successfully', request: result.rows[0] });
  } catch (error) {
    logger.error('Error updating request status:', error);
    return res.status(500).json({ error: 'Failed to update request status' });
  }
});

// Toggle the screener quality flag on a request (admin only). All users can read
// the flag via GET /, but only admins may set it.
router.patch('/:id/screener', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const { isScreener } = req.body;

  if (typeof isScreener !== 'boolean') {
    return res.status(400).json({ error: 'isScreener must be a boolean' });
  }

  try {
    // Scope to movie requests: this endpoint is mounted under /api/movie-requests
    // and the broadcast below labels the change as a movie, so don't touch TV rows.
    const result = await pool.query(
      `UPDATE requests SET is_screener = $1
       WHERE id = $2 AND (content_type IS NULL OR content_type = 'movie')
       RETURNING id, title, is_screener`,
      [isScreener, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    logger.info(`Request ${id} ("${result.rows[0].title}") screener flag set to ${isScreener} by ${req.user?.username}`);

    // Notify connected clients so the badge updates in real time
    sseManager.broadcast('request:changed', {
      changeType: 'update',
      requestId: id,
      title: result.rows[0].title,
      contentType: 'movie',
      source: 'ScreenerFlag',
      timestamp: Date.now()
    });

    res.json({ message: 'Screener flag updated successfully', isScreener: result.rows[0].is_screener });
  } catch (error) {
    logger.error('Error updating screener flag:', error);
    return res.status(500).json({ error: 'Failed to update screener flag' });
  }
});

// Delete request
router.delete('/:id', authenticateToken, async (req: AuthenticatedRequest, res) => {
  const { id } = req.params;

  try {
    if (!req.user?.isAdmin) {
      // Ownership is tracked by user_id (there is no `requested_by` column).
      // The previous query referenced a non-existent column, which threw and
      // returned 500 — blocking users from cancelling their own requests and
      // masking the ownership check entirely.
      const { rows } = await pool.query(
        'SELECT user_id, status FROM requests WHERE id = $1',
        [id]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Request not found' });
      }
      const { user_id: ownerId, status } = rows[0];
      if (ownerId !== req.user?.id) {
        return res.status(403).json({ error: 'Can only cancel your own requests' });
      }
      if (status.toLowerCase() !== 'wanted') {
        return res.status(409).json({ error: 'Only pending requests can be cancelled' });
      }
      // Include the status in the DELETE WHERE so a concurrent admin approval
      // (status: wanted → acquiring) between the SELECT above and the DELETE
      // here causes a no-op rather than deleting an in-flight request.
      const result = await pool.query(
        "DELETE FROM requests WHERE id = $1 AND LOWER(status) = 'wanted' RETURNING *",
        [id]
      );
      if (result.rows.length === 0) {
        return res.status(409).json({ error: 'Only pending requests can be cancelled' });
      }
      return res.json({ message: 'Request deleted successfully' });
    }

    const result = await pool.query('DELETE FROM requests WHERE id = $1 RETURNING *', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    await releaseInFlightTransfers(result.rows);

    res.json({ message: 'Request deleted successfully' });
  } catch (error) {
    logger.error('Error deleting request:', error);
    return res.status(500).json({ error: 'Failed to delete request' });
  }
});

// Get the current user's requests that became available since their last acknowledgement.
// Used to drive the "now available" announcement modal on app open / foreground.
//
// Query params:
//   preview=1  Bypass the watermark and return the 3 most recently available requests
//              regardless of whether they have been seen. Intended for UX testing /
//              demos; callers should not ack the watermark when using preview mode.
router.get('/newly-available', authenticateToken, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'User not authenticated' });
    }
    const userId = req.user.id;
    const preview = req.query.preview === '1' || req.query.preview === 'true';

    const watermarkClause = preview
      ? ''
      : "AND r.available_at > COALESCE(u.last_availability_seen_at, 'epoch'::timestamptz)";
    const limit = preview ? 3 : 20;

    // Movies come from r.* directly; TV episode requests store show-level
    // artwork and TMDB id on tv_shows, and we dedupe to one row per show so
    // a burst of episode availability doesn't produce N identical slides.
    //
    // available_at is best-effort: not every code path that flips status to
    // 'available' stamps it. We coalesce to requested_at so rows missing a
    // stamp still surface (especially in preview mode). In the non-preview
    // path the watermark clause requires a real available_at anyway.
    const result = await pool.query(
      `
      WITH movie_rows AS (
        SELECT
          r.id::text AS id,
          'movie'::text AS media_type,
          r.tmdb_id,
          r.title,
          r.overview,
          r.poster_path,
          r.backdrop_path,
          r.year,
          COALESCE(r.available_at, r.requested_at) AS available_at
        FROM requests r
        JOIN users u ON r.user_id = u.id
        WHERE r.user_id = $1
          AND (r.content_type IS NULL OR r.content_type = 'movie')
          AND r.status = 'available'
          ${watermarkClause}
      ),
      tv_rows AS (
        SELECT DISTINCT ON (ts.id)
          ts.id::text AS id,
          'tv'::text AS media_type,
          ts.tmdb_id,
          ts.show_title AS title,
          ts.show_overview AS overview,
          ts.poster_path,
          ts.backdrop_path,
          EXTRACT(YEAR FROM ts.first_air_date)::int AS year,
          COALESCE(r.available_at, r.requested_at) AS available_at
        FROM requests r
        JOIN users u ON r.user_id = u.id
        JOIN tv_shows ts ON r.show_id = ts.id
        WHERE r.user_id = $1
          AND r.content_type = 'episode'
          AND r.status = 'available'
          ${watermarkClause}
        ORDER BY ts.id, COALESCE(r.available_at, r.requested_at) DESC
      )
      SELECT * FROM movie_rows
      UNION ALL
      SELECT * FROM tv_rows
      ORDER BY available_at DESC
      LIMIT ${limit}
      `,
      [userId]
    );

    const requests = result.rows.map(row => ({
      id: row.id,
      mediaType: row.media_type as 'movie' | 'tv',
      tmdbId: row.tmdb_id,
      title: row.title,
      overview: row.overview,
      posterPath: row.poster_path,
      backdropPath: row.backdrop_path,
      year: row.year,
      availableAt: row.available_at,
    }));

    // Followed titles that flipped to available and the user hasn't acked yet.
    const followedResult = await pool.query(
      `
      WITH movie_follows AS (
        SELECT
          ('follow-' || r.id::text) AS id, 'movie'::text AS media_type, r.tmdb_id,
          r.title, r.overview, r.poster_path, r.backdrop_path, r.year,
          COALESCE(r.available_at, r.requested_at) AS available_at
        FROM request_follows f
        JOIN requests r ON r.tmdb_id = f.media_id
          AND (r.content_type IS NULL OR r.content_type = 'movie')
          AND r.status = 'available'
        WHERE f.follower_user_id = $1 AND f.content_type = 'movie' AND f.available_notified_at IS NOT NULL AND f.acknowledged_at IS NULL
      ),
      show_follows AS (
        SELECT DISTINCT ON (ts.id)
          ('follow-show-' || ts.id::text) AS id, 'tv'::text AS media_type, ts.tmdb_id,
          ts.show_title AS title, ts.show_overview AS overview, ts.poster_path, ts.backdrop_path,
          EXTRACT(YEAR FROM ts.first_air_date)::int AS year,
          COALESCE(r.available_at, r.requested_at) AS available_at
        FROM request_follows f
        JOIN tv_shows ts ON ts.tmdb_id = f.media_id
        JOIN requests r ON r.show_id = ts.id AND r.content_type = 'episode' AND r.status = 'available'
        WHERE f.follower_user_id = $1 AND f.content_type = 'show' AND f.available_notified_at IS NOT NULL AND f.acknowledged_at IS NULL
        ORDER BY ts.id, COALESCE(r.available_at, r.requested_at) DESC
      )
      SELECT * FROM movie_follows UNION ALL SELECT * FROM show_follows
      ORDER BY available_at DESC
      LIMIT 20
      `,
      [userId]
    );

    for (const row of followedResult.rows) {
      if (requests.some(r => r.tmdbId === row.tmdb_id && r.mediaType === row.media_type)) continue; // dedupe vs owned (same media type)
      requests.push({
        id: row.id,
        mediaType: row.media_type as 'movie' | 'tv',
        tmdbId: row.tmdb_id,
        title: row.title,
        overview: row.overview,
        posterPath: row.poster_path,
        backdropPath: row.backdrop_path,
        year: row.year,
        availableAt: row.available_at,
      });
    }

    res.json(requests);
  } catch (error) {
    logger.error('Error fetching newly available requests:', error);
    return res.status(500).json({ error: 'Failed to fetch newly available requests' });
  }
});

// Acknowledge the "newly available" batch — advances the user's watermark so the
// same titles are not shown again. Called when the modal is dismissed or a CTA fires.
router.post('/newly-available/ack', authenticateToken, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'User not authenticated' });
    }
    const userId = req.user.id;

    const result = await pool.query(
      `UPDATE users
          SET last_availability_seen_at = CURRENT_TIMESTAMP
        WHERE id = $1
        RETURNING last_availability_seen_at`,
      [userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Also stamp acknowledged_at on any unacknowledged follows for this user
    // so followed titles don't resurface in the next newly-available fetch.
    await pool.query(
      `UPDATE request_follows
          SET acknowledged_at = CURRENT_TIMESTAMP
        WHERE follower_user_id = $1
          AND available_notified_at IS NOT NULL
          AND acknowledged_at IS NULL`,
      [userId]
    );

    res.json({
      success: true,
      lastAvailabilitySeenAt: result.rows[0].last_availability_seen_at,
    });
  } catch (error) {
    logger.error('Error acknowledging newly available requests:', error);
    return res.status(500).json({ error: 'Failed to acknowledge newly available requests' });
  }
});

// Get requests for a specific user
router.get('/user/:username', authenticateToken, async (req: AuthenticatedRequest, res) => {
  try {
    const { username } = req.params;
    const excludeStatus = typeof req.query.excludeStatus === 'string'
      ? req.query.excludeStatus.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
      : [];

    // Users can only view their own requests, unless they're admin
    if (req.user?.username !== username && !req.user?.isAdmin) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const params: string[] = [username];
    let excludeClause = '';
    if (excludeStatus.length > 0) {
      const placeholders = excludeStatus.map((_, i) => `$${i + 2}`).join(', ');
      excludeClause = `AND LOWER(r.status) NOT IN (${placeholders})`;
      params.push(...excludeStatus);
    }

    const result = await pool.query(`
      SELECT
        r.id,
        r.user_id,
        r.tmdb_id,
        r.title,
        r.overview,
        r.poster_path,
        r.backdrop_path,
        r.year,
        to_char(r.release_date, 'YYYY-MM-DD') AS release_date,
        r.vote_average,
        r.content_rating,
        r.imdb_id,
        r.rotten_tomatoes_critics,
        r.rotten_tomatoes_audience,
        r.popularity,
        r.requested_at,
        r.status,
        r.notes,
        r.rejection_reason,
        r.putio_transfer_id,
        r.putio_transfer_status,
        r.putio_transfer_progress,
        r.putio_transfer_speed,
        r.putio_transfer_eta,
        r.putio_transfer_added_at,
        r.putio_transfer_completed_at,
        r.notification_sent,
        r.notification_sent_at,
        r.archived_at,
        r.available_at,
        r.requestor_email,
        r.torrent_count,
        r.torrent_best_quality,
        r.torrent_best_seeders,
        r.torrent_health_score,
        r.torrent_last_checked,
        u.username
      FROM requests r
      JOIN users u ON r.user_id = u.id
      WHERE u.username = $1
        AND (r.content_type IS NULL OR r.content_type = 'movie')
        ${excludeClause}
      ORDER BY r.requested_at DESC
    `, params);

    const requests: MovieRequest[] = result.rows.map(row => ({
      id: row.id,
      movie: {
        id: row.tmdb_id,
        title: row.title,
        overview: row.overview,
        poster_path: row.tv_poster_path || row.poster_path,
        backdrop_path: row.backdrop_path,
        release_date: row.release_date || (row.year ? `${row.year}-01-01` : ''),
        vote_average: row.vote_average || 0,
        genre_ids: typeof row.genre_ids === 'string' ? JSON.parse(row.genre_ids) : (row.genre_ids || []),
        content_rating: row.content_rating,
        imdb_id: row.imdb_id,
        rotten_tomatoes: (row.rotten_tomatoes_critics !== null || row.rotten_tomatoes_audience !== null) ? {
          critics_score: row.rotten_tomatoes_critics,
          audience_score: row.rotten_tomatoes_audience
        } : undefined,
        popularity: row.popularity
      },
      requestedBy: row.username || row.user_id,
      requestedAt: row.requested_at,
      status: row.status,
      notes: row.notes,
      rejectionReason: row.rejection_reason,
      // Put.io transfer tracking
      putioTransferId: row.putio_transfer_id,
      putioTransferStatus: row.putio_transfer_status,
      putioTransferProgress: row.putio_transfer_progress,
      putioTransferSpeed: row.putio_transfer_speed,
      putioTransferEta: row.putio_transfer_eta,
      putioTransferAddedAt: row.putio_transfer_added_at,
      putioTransferCompletedAt: row.putio_transfer_completed_at,
      // Notification and archiving fields
      notificationSent: row.notification_sent,
      notificationSentAt: row.notification_sent_at,
      archivedAt: row.archived_at,
      requestorEmail: row.requestor_email,
      // Torrent availability data - set when availability check was performed (including 0-count results)
      torrentAvailability: (row.torrent_last_checked !== null) ? {
        count: row.torrent_count || 0,
        bestQuality: row.torrent_best_quality,
        bestSeeders: row.torrent_best_seeders || 0,
        healthScore: row.torrent_health_score || 0,
        lastChecked: row.torrent_last_checked
      } : undefined
    }));

    res.json(requests);
  } catch (error) {
    logger.error('Error fetching user requests:', error);
    return res.status(500).json({ error: 'Failed to fetch user requests' });
  }
});

// Get request statistics for the current user
router.get('/stats', authenticateToken, async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'User not authenticated' });
    }
    const userId = req.user.id;
    
    const [statusStats, genreStats, monthlyStats, dailyStats] = await Promise.all([
      // Status statistics for current user
      pool.query(`
        SELECT status, COUNT(*) as count
        FROM requests
        WHERE user_id = $1
        GROUP BY status
        ORDER BY count DESC
      `, [userId]),
      
      // Genre statistics - detect data type and use appropriate query
      (async () => {
        try {
          // Check what data type genre_ids is
          const typeCheck = await pool.query(`
            SELECT data_type 
            FROM information_schema.columns 
            WHERE table_name = 'requests' AND column_name = 'genre_ids'
          `);
          
          const isJsonType = typeCheck.rows[0]?.data_type === 'json';
          
          if (isJsonType) {
            // Use JSON functions for development
            return await pool.query(`
              SELECT 
                genre_id::INTEGER as genre_id,
                COUNT(*) as count
              FROM requests r,
              LATERAL JSON_ARRAY_ELEMENTS_TEXT(r.genre_ids) AS genre_id
              WHERE r.user_id = $1 
                AND r.genre_ids IS NOT NULL 
                AND JSON_ARRAY_LENGTH(r.genre_ids) > 0
              GROUP BY genre_id::INTEGER
              ORDER BY count DESC
              LIMIT 10
            `, [userId]);
          } else {
            // Use array functions for production
            return await pool.query(`
              SELECT 
                genre_id as genre_id,
                COUNT(*) as count
              FROM requests r,
              LATERAL UNNEST(r.genre_ids) AS genre_id
              WHERE r.user_id = $1 
                AND r.genre_ids IS NOT NULL 
                AND array_length(r.genre_ids, 1) > 0
              GROUP BY genre_id
              ORDER BY count DESC
              LIMIT 10
            `, [userId]);
          }
        } catch (error) {
          logger.error('Error in genre statistics query:', error);
          return { rows: [] };
        }
      })(),
      
      // Monthly request statistics (last 12 months) for current user
      pool.query(`
        SELECT 
          DATE_TRUNC('month', requested_at) as month,
          COUNT(*) as count
        FROM requests
        WHERE user_id = $1 AND requested_at >= CURRENT_DATE - INTERVAL '12 months'
        GROUP BY DATE_TRUNC('month', requested_at)
        ORDER BY month DESC
      `, [userId]),
      
      // Daily request statistics (last 90 days) for current user
      pool.query(`
        SELECT
          DATE(requested_at) as date,
          COUNT(*)::INTEGER as count
        FROM requests
        WHERE user_id = $1 AND requested_at >= CURRENT_DATE - INTERVAL '90 days'
        GROUP BY DATE(requested_at)
        ORDER BY date ASC
      `, [userId])
    ]);

    res.json({
      statusBreakdown: statusStats.rows,
      topGenres: genreStats.rows,
      monthlyRequests: monthlyStats.rows,
      dailyRequests: dailyStats.rows
    });
  } catch (error) {
    logger.error('Error fetching request statistics:', error);
    return res.status(500).json({ error: 'Failed to fetch statistics' });
  }
});


// Update request notes (user can update their own notes)
router.patch('/:id/notes', authenticateToken, async (req: AuthenticatedRequest, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;

    // Check if request exists and get the owner
    const existingRequest = await pool.query(
      'SELECT u.username FROM requests r JOIN users u ON r.user_id = u.id WHERE r.id = $1',
      [id]
    );

    if (existingRequest.rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    // Users can only update their own request notes, unless they're admin
    const requestOwner = existingRequest.rows[0].username;
    if (req.user?.username !== requestOwner && !req.user?.isAdmin) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await pool.query(
      'UPDATE requests SET notes = $1 WHERE id = $2',
      [notes, id]
    );

    res.json({ message: 'Notes updated successfully' });
  } catch (error) {
    logger.error('Error updating request notes:', error);
    return res.status(500).json({ error: 'Failed to update notes' });
  }
});

// Check and update completed transfers
router.post('/check-completed', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    // Find requests with completed transfers but still in 'acquiring' status
    const result = await pool.query(`
      UPDATE requests
      SET status = 'available',
          ${STAMP_AVAILABLE_AT}
      WHERE status = 'acquiring'
        AND putio_transfer_progress >= 100
        AND putio_transfer_status IN ('COMPLETED', 'SEEDING')
      RETURNING id, title, putio_transfer_progress
    `);

    logger.info(`Auto-transitioned ${result.rows.length} completed transfers to 'available' status`);
    
    res.json({ 
      message: `Updated ${result.rows.length} completed transfers`,
      updatedRequests: result.rows
    });
  } catch (error) {
    logger.error('Error checking completed transfers:', error);
    return res.status(500).json({ error: 'Failed to check completed transfers' });
  }
});

// Re-run the torrent availability check for a single request. Admin-only
// because the underlying Jackett search is a shared rate-limited resource.
// Writes torrent_count / torrent_best_* / torrent_last_checked into the
// requests row and returns the fresh availability shape the GET endpoints
// serialize so callers can patch state in place.
router.post('/:id/check-availability', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  const requestId = parseInt(req.params.id, 10);
  if (isNaN(requestId)) {
    return res.status(400).json({ error: 'Invalid request id' });
  }

  const availabilityService = getAvailabilityService();
  if (!availabilityService) {
    return res.status(503).json({ error: 'Availability service not configured' });
  }

  try {
    // manualCheck runs the Jackett search, scores results, and persists
    // torrent_* columns + torrent_last_checked. Throws on request not found.
    // Silent: this endpoint is hit by the iOS app's stale-refresh sweep on
    // every requests-view load; the proactive scheduler owns push delivery.
    const result = await availabilityService.manualCheck(requestId, true);

    return res.json({
      torrentAvailability: {
        count: result.torrentCount,
        bestQuality: result.bestQuality,
        bestSeeders: result.bestSeeders,
        healthScore: result.healthScore,
        lastChecked: new Date()
      }
    });
  } catch (error) {
    if (error instanceof TorrentSearchNotConfiguredError) {
      return res.status(409).json({ error: error.message, code: 'torrent_search_not_configured' });
    }
    logger.error(`Error running manual availability check for request ${requestId}:`, error);
    const message = error instanceof Error ? error.message : 'Availability check failed';
    // Distinguish request-not-found so the client can clean up stale rows.
    if (message.toLowerCase().includes('not found')) {
      return res.status(404).json({ error: 'Request not found' });
    }
    return res.status(500).json({ error: message });
  }
});

// Start download (transition from 'wanted' to 'acquiring')
router.post('/:id/download', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { id } = req.params;
    const { magnetUri, torrentTitle } = req.body;

    if (!magnetUri) {
      return res.status(400).json({ error: 'Magnet URI is required' });
    }

    // Sync the request's screener flag to whatever the selected torrent's title
    // indicates, stamped after the request moves to 'acquiring' so the badge
    // reflects the quality the user is actually getting (see syncScreenerFlag:
    // two-way, and a no-op when no title is provided so a manual flag is kept).

    // Check if request exists and is in 'wanted' status
    const requestResult = await pool.query(
      'SELECT id, status, title FROM requests WHERE id = $1',
      [id]
    );

    if (requestResult.rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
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
        logger.info('Detected Jackett URL, downloading torrent file first...');
        
        // Download the torrent file from Jackett
        const torrentBuffer = await downloadTorrentFromJackett(magnetUri);
        
        // Use Put.io's file upload method instead of URL method
        const transfer = await putioService.addTransferFromBuffer(torrentBuffer, `request-${id}.torrent`);
        
        // Update request status to 'acquiring' and save transfer info
        // Guard against persisting a name that isn't a real string (never
        // put.io's synthetic placeholder here — this code path always has a
        // real transfer object from addTransferFromBuffer).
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
        `, [id, transfer.id, transfer.status, normalizeProgress(transfer.percent_done) || 0, bufferTransferName]);

        await syncScreenerFlag(pool, id, torrentTitle);

        logger.info(`Started download for request ${id}: "${request.title}" (Transfer ID: ${transfer.id})`);

        // Broadcast SSE event for immediate UI update
        sseManager.broadcast('transfer:progress', {
          requestId: id,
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
      `, [id, transfer.id, transfer.status, normalizeProgress(transfer.percent_done) || 0, magnetTransferName]);

      await syncScreenerFlag(pool, id, torrentTitle);

      logger.info(`Started download for request ${id}: "${request.title}" (Transfer ID: ${transfer.id})`);

      // Broadcast SSE event for immediate UI update
      sseManager.broadcast('transfer:progress', {
        requestId: id,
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
        logger.info(`Transfer already exists for request ${id}: "${request.title}" (Existing Transfer ID: ${putioError.existingTransferId})`);
        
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
            `, [id, existingTransfer.id, existingTransfer.status, normalizeProgress(existingTransfer.percent_done) || 0, existingTransferName]);

            await syncScreenerFlag(pool, id, torrentTitle);

            // Broadcast SSE event for immediate UI update
            sseManager.broadcast('transfer:progress', {
              requestId: id,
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
        `, [id, putioError.existingTransferId, null]);

        await syncScreenerFlag(pool, id, torrentTitle);

        return res.json({
          message: 'Download already in progress',
          transfer: {
            id: putioError.existingTransferId,
            status: 'DOWNLOADING',
            progress: 0
          }
        });
      }
      
      logger.error('Error starting put.io transfer:', putioError);
      if (putioError instanceof Error) {
        const errorInfo = categorizePutioError(putioError);
        return res.status(errorInfo.status).json({ 
          error: errorInfo.message,
          details: errorInfo.details
        });
      }
      
      return res.status(500).json({ 
        error: 'Failed to start download',
        details: 'An unexpected error occurred'
      });
    }
  } catch (error) {
    logger.error('Error starting download:', error);
    return res.status(500).json({ error: 'Failed to start download' });
  }
});

// Get all downloading movies (status: acquiring)
router.get('/downloading', authenticateToken, async (_req: AuthenticatedRequest, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        r.id,
        r.tmdb_id,
        r.title,
        r.year,
        r.poster_path,
        r.overview,
        r.status,
        r.requested_at,
        r.putio_transfer_id,
        r.putio_transfer_status,
        r.putio_transfer_progress,
        r.putio_transfer_completion_progress,
        r.putio_transfer_speed,
        r.putio_transfer_eta,
        r.putio_transfer_added_at,
        r.putio_transfer_completed_at,
        ${plexMissingSql('r')} AS plex_missing,
        u.username as requester_name
      FROM requests r
      JOIN users u ON r.user_id = u.id
      WHERE r.status = 'acquiring'
      ORDER BY r.putio_transfer_added_at DESC
    `);

    // Overlay live stall state from the in-memory tracker. The DB doesn't
    // persist isStalled/stalledSince — they live only in transferStateTracker
    // — so without this overlay the REST response would always report
    // isStalled:false and clients would lose the amber stalled state on every
    // page refresh until an SSE transition event re-fired.
    const stallByTransferId = transferStateTracker.getStallStateByTransferId();

    const downloadingMovies = result.rows.map(row => {
      const stall = stallByTransferId.get(row.putio_transfer_id);
      return {
        id: row.id,
        tmdbId: row.tmdb_id,
        title: row.title,
        year: row.year,
        posterPath: row.poster_path,
        overview: row.overview,
        status: row.status,
        requestedAt: row.requested_at,
        requesterName: row.requester_name,
        putioTransfer: {
          id: row.putio_transfer_id,
          status: row.putio_transfer_status,
          progress: parseFloat(row.putio_transfer_progress) || 0,
          completionProgress: row.putio_transfer_completion_progress == null
            ? null
            : parseFloat(row.putio_transfer_completion_progress),
          speed: row.putio_transfer_speed || 0,
          eta: row.putio_transfer_eta,
          addedAt: row.putio_transfer_added_at,
          completedAt: row.putio_transfer_completed_at,
          isStalled: stall?.isStalled ?? false,
          stalledSince: stall?.stalledSince ?? null,
          plexMissing: row.plex_missing === true
        }
      };
    });

    res.json(downloadingMovies);
  } catch (error) {
    logger.error('Error fetching downloading movies:', error);
    res.status(500).json({ error: 'Failed to fetch downloading movies' });
  }
});

export default router;