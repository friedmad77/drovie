import { Pool } from 'pg';
import plexSearchService from '../../plex/services/plexSearchService';
import type { TVShowAvailability } from '../../plex/services/plexUtils';
import { resolveEpisodeAvailabilityByTmdbId } from '../../plex/services/plexEpisodeSyncLookup';
import emailService from '../../admin/services/emailService';
import pushNotificationService from '../../external-services/services/pushNotificationService';
import fanartService from '../../external-services/services/fanartService';
import { extractYearFromRequest, toIsoDateString } from '../../../shared/utils/dateUtils';
import { STAMP_AVAILABLE_AT } from '../../../shared/utils/requestSql';
import ApiResponseCacheService from '../../admin/services/apiResponseCacheService';
import tvShowCacheService from '../../tv-shows/services/tvShowCacheService';
import { createServiceLogger } from '../../../utils/logger';
import { sseManager } from '../../../shared/services/sseManager';
import { posterUrl, backdropUrl } from '../../../shared/tmdb/imageUrls';
import { notifyMovieFollowers, notifyShowFollowers } from './followNotifier';

const logger = createServiceLogger('AvailabilityCheck');

interface RequestRow {
  id: string; // Changed to string for UUID support
  tmdb_id: number;
  title: string;
  status: string;
  content_type: 'movie' | 'episode';
  release_date?: string | Date;
  year?: number;
  imdb_id?: string;
  requested_by?: string;
  // Episode-specific fields
  show_id?: string;
  season_number?: number;
  episode_number?: number;
  episode_title?: string;
  /** TMDB air date (a pg DATE, so a Date at local midnight). */
  episode_air_date?: string | Date | null;
  show_title?: string; // From JOIN with tv_shows
  first_air_date?: string | Date; // From JOIN with tv_shows
  poster_path?: string;
}

interface AvailabilityCheckResult {
  checkedCount: number;
  updatedCount: number;
}

interface UpdateRequestToAvailableOptions {
  plexMovieKey?: string;
  /** For episodes, the owning show's Plex rating key (stored as the library
   * reference). Keeps the 'available row carries its show library key'
   * invariant on the webhook path, which has no prior updatePlexAvailability. */
  plexLibraryKey?: string;
}

interface MovieCheckResult {
  id: string;
  title: string;
  year?: number;
  status: 'found' | 'not_found' | 'error';
  errorMessage?: string;
  previousStatus?: string;
  newStatus?: string;
  posterPath?: string;
}

interface TVShowCheckResult {
  id: string;
  title: string;
  year?: number;
  status: 'found' | 'not_found' | 'error';
  errorMessage?: string;
  previousStatus?: string;
  newStatus?: string;
  posterPath?: string;
  // TV show specific fields
  type: 'tv_show';
  requestedSeasons?: number[];
  requestedEpisodes?: { [seasonNumber: number]: number[] };
  availableSeasons?: number[];
  availableEpisodes?: { [seasonNumber: number]: number[] };
  episodeAvailabilityDetails?: string;
}

// Union type for both movie and TV show results
type ContentCheckResult = (MovieCheckResult & { type: 'movie' }) | TVShowCheckResult;

interface DetailedAvailabilityCheckResult {
  summary: AvailabilityCheckResult & {
    movies: {
      total: number;
      found: number;
      updated: number;
    };
    tvShows: {
      total: number;
      found: number;
      updated: number;
    };
  };
  results: ContentCheckResult[];
}

interface UserInfo {
  id: number;
  email?: string;
  username: string;
  poster_path?: string;
  overview?: string;
  vote_average?: number;
  content_rating?: string;
  genre_ids?: number[];
}

/**
 * Shared service for handling Plex availability checks and request status updates
 * Consolidates logic previously duplicated across multiple endpoints and services
 */
export class AvailabilityCheckService {
  private apiCacheService: ApiResponseCacheService;

  constructor(private pool: Pool) {
    this.apiCacheService = new ApiResponseCacheService(pool);
  }

  /**
   * Check and update both movie and TV show requests with specified statuses for Plex availability
   * Now works with unified requests table
   */
  async checkAndUpdateAllRequestsForStatuses(
    statuses: string[], 
    context: string = 'availability check'
  ): Promise<AvailabilityCheckResult> {
    try {
      // Get all requests (movies and episodes) with specified statuses from unified table
      // Include episodes with status='available' but plex_available=false (downloaded but not yet scanned by Plex)
      const query = `
        SELECT r.id, r.tmdb_id, r.title, r.status, r.content_type, r.release_date, r.year, r.imdb_id,
               r.show_id, r.season_number, r.episode_number, r.episode_title, r.poster_path, r.plex_available,
               r.episode_air_date,
               u.username as requested_by,
               tv.show_title, tv.first_air_date
        FROM requests r
        JOIN users u ON r.user_id = u.id
        LEFT JOIN tv_shows tv ON r.show_id = tv.id
        WHERE (
            r.status = ANY($1)
            OR (r.status = 'available' AND r.plex_available = false)
          )
          AND r.archived_at IS NULL
        ORDER BY r.requested_at DESC
      `;
      
      const result = await this.pool.query(query, [statuses]);
      const requests = result.rows;

      if (requests.length === 0) {
        logger.info(`${context}: No requests with status(es) [${statuses.join(', ')}] found`);
        return { checkedCount: 0, updatedCount: 0 };
      }

      logger.info(`${context}: Found ${requests.length} requests with status(es) [${statuses.join(', ')}] to check for Plex availability`);
      
      let checkedCount = 0;
      let updatedCount = 0;
      
      for (const request of requests) {
        try {
          if (!request.content_type || request.content_type === 'movie') {
            // Handle movie availability
            const title = request.title;
            const year = extractYearFromRequest(request);

            const isAvailable = await plexSearchService.isMovieAvailable(title, year, request.tmdb_id);
            checkedCount++;

            if (isAvailable) {
              await this.updateRequestToAvailable(request, context);
              updatedCount++;
            } else {
              logger.debug(`${context}: Request ${request.id} (${title}) - not found on Plex, status remains '${request.status}'`);
            }
          } else if (request.content_type === 'episode') {
            // Handle episode availability via the id-based sync-DB resolver
            // (title-independent; same definition of "available" as the
            // scheduler forward-check and the library.new webhook).
            const showTitle = request.show_title;

            const { isAvailable } = await resolveEpisodeAvailabilityByTmdbId(
              this.pool,
              request.tmdb_id,
              request.season_number!,
              request.episode_number!,
              request.episode_air_date
            );
            checkedCount++;

            if (isAvailable) {
              await this.updateRequestToAvailable(request, context);
              updatedCount++;
            } else {
              logger.debug(`${context}: Request ${request.id} (${showTitle} S${request.season_number}E${request.episode_number}) - not found on Plex, status remains '${request.status}'`);
            }
          }

        } catch (error) {
          logger.error(`${context}: Error checking request ${request.id}:`, error);
          checkedCount++;
        }
      }

      logger.info(`${context} completed: ${checkedCount} requests checked, ${updatedCount} statuses updated`);
      
      return { checkedCount, updatedCount };
      
    } catch (error) {
      logger.error(`Error during ${context}:`, error);
      throw error;
    }
  }

  /**
   * Check and update movie requests with specified statuses for Plex availability
   */
  async checkAndUpdateRequestsForStatuses(
    statuses: string[], 
    context: string = 'availability check'
  ): Promise<AvailabilityCheckResult> {
    try {
      // Get all requests with specified statuses that aren't archived
      // Include movies with status='available' but plex_available=false (downloaded but not yet scanned by Plex)
      const query = `
        SELECT r.id, r.tmdb_id, r.title, r.status, r.release_date, r.year, r.imdb_id, r.plex_available, u.username as requested_by
        FROM requests r
        JOIN users u ON r.user_id = u.id
        WHERE (
            r.status = ANY($1)
            OR (r.status = 'available' AND r.plex_available = false)
          )
          AND r.archived_at IS NULL
        ORDER BY r.requested_at DESC
      `;
      
      const result = await this.pool.query(query, [statuses]);
      const requests = result.rows;

      if (requests.length === 0) {
        logger.info(`${context}: No requests with status(es) [${statuses.join(', ')}] found`);
        return { checkedCount: 0, updatedCount: 0 };
      }

      logger.info(`${context}: Found ${requests.length} requests with status(es) [${statuses.join(', ')}] to check for Plex availability`);
      
      let checkedCount = 0;
      let updatedCount = 0;
      
      for (const request of requests) {
        try {
          const title = request.title;
          const year = extractYearFromRequest(request);

          const isAvailable = await plexSearchService.isMovieAvailable(title, year, request.tmdb_id);
          checkedCount++;

          if (isAvailable) {
            // Update status to 'available'
            await this.updateRequestToAvailable(request, context);
            updatedCount++;
          } else {
            logger.debug(`${context}: Request ${request.id} (${title}) - not found on Plex, status remains '${request.status}'`);
          }

        } catch (error) {
          logger.error(`${context}: Error checking request ${request.id}:`, error);
          checkedCount++;
        }
      }

      logger.info(`${context} completed: ${checkedCount} requests checked, ${updatedCount} statuses updated`);
      
      return { checkedCount, updatedCount };
      
    } catch (error) {
      logger.error(`Error during ${context}:`, error);
      throw error;
    }
  }

  /**
   * Update a single request to 'available' status and send notifications
   */
  async updateRequestToAvailable(
    request: RequestRow,
    context: string,
    options?: UpdateRequestToAvailableOptions
  ): Promise<void> {
    // Atomic transition guard: only flip (and therefore notify) a row that isn't
    // already fully available-on-Plex. Multiple unsynchronized callers — the
    // library.new webhook, the TV reconciler, the admin bulk sweep, and the
    // per-request manual check — can each observe the same
    // `plex_available = false` row and race here. Without `RETURNING` + a
    // rowCount check, two concurrent winners would each send the requester a
    // duplicate email + push. The WHERE clause makes the losing UPDATE a no-op,
    // and the early return below suppresses its notifications.
    //
    // `IS DISTINCT FROM` (not `NOT (... AND ... = true)`) so a legacy row with
    // `plex_available IS NULL` — never true — still counts as a pending flip
    // rather than being silently excluded by three-valued logic.
    //
    // Note: this guard keys off `plex_available` as the "already notified"
    // signal, so callers must NOT pre-stamp `plex_available = true` before
    // calling this — that would defeat the guard and suppress the notification.
    // This is why the scheduler forward-check and the manual check both probe
    // Plex read-only and let this method perform the one authoritative write.
    const flip = await this.pool.query(
      `UPDATE requests
       SET status = $1,
           plex_available = true,
           plex_movie_key = COALESCE($3, plex_movie_key),
           plex_library_key = COALESCE($4, plex_library_key),
           ${STAMP_AVAILABLE_AT}
       WHERE id = $2
         AND (status IS DISTINCT FROM 'available' OR plex_available IS DISTINCT FROM true)
       RETURNING id`,
      ['available', request.id.toString(), options?.plexMovieKey || null, options?.plexLibraryKey || null]
    );

    if (flip.rowCount === 0) {
      logger.debug(
        `${context}: Request ${request.id} (${request.title}) already available on Plex — skipping duplicate notification`
      );
      return;
    }

    const isEpisode = request.content_type === 'episode';
    const mediaLabel = isEpisode ? 'TV episode' : 'movie';
    logger.info(`${context}: Updated ${mediaLabel} request ${request.id} (${request.title}) from '${request.status}' to 'available' - found on Plex`);

    // Broadcast SSE event to all connected clients for real-time UI updates
    try {
      sseManager.broadcast('request:changed', {
        changeType: 'update',
        requestId: request.id.toString(),
        tmdbId: request.tmdb_id,
        previousStatus: request.status,
        newStatus: 'available',
        title: request.title,
        contentType: request.content_type || 'movie',
        source: context,
        timestamp: Date.now()
      });
      logger.debug(`${context}: Broadcasted SSE event for request ${request.id}`);
    } catch (error) {
      logger.warn(`${context}: Failed to broadcast SSE event:`, error);
      // Continue execution - SSE failure shouldn't block availability updates
    }

    // Invalidate recently added Plex cache since new content became available
    try {
      await this.apiCacheService.invalidateCache('recently_added_plex');
      logger.debug(`${context}: Invalidated recently_added_plex cache due to new availability`);
    } catch (error) {
      logger.warn(`${context}: Failed to invalidate recently_added_plex cache:`, error);
    }

    // For episode flips, also bust the show's tv_show_cache row. Without this
    // the enrich endpoint keeps serving the stale isAvailableOnPlex=false
    // until the 24h TTL expires.
    if (isEpisode && request.tmdb_id) {
      try {
        await tvShowCacheService.invalidateTVShow(request.tmdb_id);
        logger.debug(`${context}: Invalidated tv_show_cache for tmdb_id ${request.tmdb_id}`);
      } catch (error) {
        logger.warn(`${context}: Failed to invalidate tv_show_cache for tmdb_id ${request.tmdb_id}:`, error);
      }
    }

    // Send notifications
    if (isEpisode) {
      await this.sendTVShowAvailableNotifications(request, context);
    } else {
      await this.sendMovieAvailableNotifications(request, context);
    }
  }

  /**
   * Send email and push notifications for newly available movies
   */
  private async sendMovieAvailableNotifications(request: RequestRow, context: string): Promise<void> {
    try {
      // Get user info and complete movie data for the request
      const userQuery = await this.pool.query(
        // vote_average is the TMDB 0-10 rating. It must NOT be aliased from
        // rotten_tomatoes_critics (a 0-100 percentage) — the email renders this
        // as `${movieRating}/10`, so doing so mailed users "87/10".
        'SELECT u.id, u.email, u.username, r.poster_path, r.overview, r.vote_average, r.content_rating, r.genre_ids FROM users u JOIN requests r ON u.id = r.user_id WHERE r.id = $1',
        [request.id.toString()]
      );
      
      if (userQuery.rows.length === 0) {
        logger.warn(`${context}: No user found for request ${request.id}`);
        return;
      }

      const user: UserInfo = userQuery.rows[0];

      // Cooldown backstop for the OWNER's channels, checked here rather than
      // only inside the push service so it covers the email below as well.
      // Correctness still belongs to the atomic guard above; this bounds the
      // blast radius if something re-arms that guard in a loop.
      //
      // Scope matters: this is a per-(user, request) cooldown, so it must gate
      // only the owner's email + push. Returning early here would also skip the
      // follower fan-out at the end of this method — silently dropping everyone
      // who "+1"d the request. Followers get their own independent cooldown
      // inside `sendMediaAvailableNotification`.
      const ownerRecentlyNotified = await pushNotificationService.wasMediaAvailableRecentlySent(user.id, request.id);
      if (ownerRecentlyNotified) {
        logger.warn(
          `${context}: Suppressed duplicate availability notification for ${user.username}: "${request.title}" (request ${request.id}) — already notified recently`
        );
      }

      // Get Plex URL from settings (simplified for shared service)
      const plexUrl = await this.getPlexMovieUrl();

      // Build poster URL if available
      const moviePoster = posterUrl(user.poster_path, 'w300');

      // Get genre names from genre_ids (simplified for shared service)
      const genreNames = user.genre_ids && Array.isArray(user.genre_ids)
        ? user.genre_ids.map((id: number) => `Genre ${id}`)
        : undefined;

      const year = extractYearFromRequest(request);

      // Fetch clearLogo and backgroundSquare for rich email templates
      // Same logic as movies route - first check plex_movies, then fallback to Fanart.tv
      let clearLogo: string | null = null;
      let backgroundSquare: string | null = null;

      try {
        // Check plex_movies table first (from Plex sync)
        const plexMovieResult = await this.pool.query(
          'SELECT background_square_url, clearlogo_url FROM plex_movies WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
          [request.tmdb_id]
        );

        if (plexMovieResult.rows.length > 0) {
          if (plexMovieResult.rows[0].clearlogo_url) {
            clearLogo = plexMovieResult.rows[0].clearlogo_url;
          }
          if (plexMovieResult.rows[0].background_square_url) {
            backgroundSquare = plexMovieResult.rows[0].background_square_url;
          }
        }

        // Fallback to Fanart.tv if Plex doesn't have clearLogo or backgroundSquare
        if (!clearLogo || !backgroundSquare) {
          const fanartImages = await fanartService.getMovieImages(request.tmdb_id);
          if (fanartImages) {
            if (!clearLogo && fanartImages.clearLogo) {
              clearLogo = fanartImages.clearLogo;
            }
            if (!backgroundSquare && fanartImages.background) {
              backgroundSquare = fanartImages.background;
            }
          }
        }

        // Final fallback: Use TMDB backdrop if we have clearLogo but no background
        if (clearLogo && !backgroundSquare) {
          // Get backdrop_path from the request data
          const backdropResult = await this.pool.query(
            'SELECT backdrop_path FROM requests WHERE id = $1',
            [request.id.toString()]
          );
          if (backdropResult.rows.length > 0 && backdropResult.rows[0].backdrop_path) {
            backgroundSquare = backdropUrl(backdropResult.rows[0].backdrop_path, 'w1280')!;
          }
        }
      } catch (imageError) {
        logger.debug(`${context}: Failed to fetch images for movie ${request.tmdb_id}:`, imageError);
        // Non-critical - continue without rich images
      }

      if (ownerRecentlyNotified) {
        // Owner suppressed — skip their email + push, but fall through to the
        // follower fan-out below.
      } else if (user.email) {
        try {
          await emailService.sendMovieAvailableEmail({
            toEmail: user.email,
            toName: user.username,
            toUserId: user.id,
            toUsername: user.username,
            requestId: parseInt(request.id.toString()),
            movieId: request.tmdb_id, // TMDB movie ID for correct URL linking
            movieTitle: request.title,
            movieYear: year?.toString(),
            movieOverview: user.overview,
            moviePoster: moviePoster,
            movieRating: user.vote_average,
            movieGenres: genreNames,
            movieContentRating: user.content_rating,
            plexUrl,
            // Rich email template images (same as app displays)
            movieBackground: backgroundSquare || undefined,
            movieClearLogo: clearLogo || undefined,
          });
        } catch (emailError) {
          logger.error(`${context}: Failed to send movie available email for request ${request.id}:`, emailError);
        }
      } else {
        logger.info(`${context}: No email address for user ${user.username}, skipping email notification`);
      }

      // Send push notification
      if (!ownerRecentlyNotified) {
        await pushNotificationService.sendMediaAvailableNotification({
          mediaTitle: request.title,
          mediaType: 'movie',
          mediaYear: year?.toString(),
          mediaId: request.tmdb_id,
          requestId: parseInt(request.id.toString()),
          userId: user.id
        });
      }

      // Fan-out availability notification to followers (users who "+1"d this request)
      try {
        await notifyMovieFollowers(
          this.pool,
          { tmdb_id: request.tmdb_id, title: request.title, year, ownerId: user.id, requestId: parseInt(request.id.toString(), 10) },
          pushNotificationService,
        );
      } catch (error) {
        logger.warn(`${context}: follower fan-out failed for request ${request.id}:`, error);
      }

      logger.info(`${context}: Queued movie available notifications for ${user.username}: "${request.title}"`);
    } catch (error) {
      logger.error(`${context}: Failed to send notifications for request ${request.id}:`, error);
    }
  }

  /**
   * Send email and push notifications for newly available TV episodes
   */
  private async sendTVShowAvailableNotifications(request: RequestRow, context: string): Promise<void> {
    try {
      const result = await this.pool.query(`
        SELECT
          u.id as user_id,
          u.email,
          u.username,
          r.season_number,
          r.episode_number,
          r.episode_title,
          tv.tmdb_id as show_tmdb_id,
          tv.show_title,
          tv.show_overview,
          tv.poster_path,
          tv.backdrop_path,
          tv.first_air_date,
          tv.vote_average,
          tv.genre_ids,
          tv.content_rating
        FROM requests r
        JOIN users u ON r.user_id = u.id
        LEFT JOIN tv_shows tv ON r.show_id = tv.id
        WHERE r.id = $1
      `, [request.id.toString()]);

      if (result.rows.length === 0) {
        logger.warn(`${context}: No TV show data found for request ${request.id}`);
        return;
      }

      const row = result.rows[0];

      // Same cooldown backstop as the movie path — gates this method's email
      // and push for the OWNER only, never the follower fan-out below.
      // See sendMovieAvailableNotifications.
      const ownerRecentlyNotified = await pushNotificationService.wasMediaAvailableRecentlySent(row.user_id, request.id);
      if (ownerRecentlyNotified) {
        logger.warn(
          `${context}: Suppressed duplicate availability notification for ${row.username}: "${row.show_title || request.title}" (request ${request.id}) — already notified recently`
        );
      }

      const showTitle = row.show_title || request.show_title || request.title;
      // `tv.first_air_date` is a Postgres `date`, which pg returns as a JS Date.
      // Everything downstream — `EmailData.firstAirDate` and the templates that
      // `.split('-')` it — is written for a `YYYY-MM-DD` string, and the row is
      // `any`, so the mismatch is invisible to the compiler. Normalize here, at
      // the boundary where the DB type is known.
      const firstAirDate = toIsoDateString(row.first_air_date) ?? toIsoDateString(request.first_air_date);
      const mediaYear = firstAirDate ? firstAirDate.slice(0, 4) : undefined;
      const showTmdbId = row.show_tmdb_id || request.tmdb_id;

      const seasonNumber = row.season_number ?? request.season_number;
      const episodeNumber = row.episode_number ?? request.episode_number;
      const episodeDetails = seasonNumber && episodeNumber ? `S${seasonNumber}: Ep ${episodeNumber}` : undefined;

      const tvShowPoster = posterUrl(row.poster_path, 'w300');
      const tvShowBackground = backdropUrl(row.backdrop_path, 'w780');

      if (ownerRecentlyNotified) {
        // Owner suppressed — skip their email + push, but still fan out below.
      } else if (row.email) {
        // Isolated exactly like the movie path's email call, and for a reason
        // paid for in production: this await was previously bare, so when the
        // email service threw on a Date-valued `firstAirDate` the exception
        // unwound past the push below — and `sendMediaAvailableNotification` is
        // the only writer of the media inbox row — and past the follower
        // fan-out, to the method-level catch. One formatting bug in a template
        // silenced email, push, in-app inbox and "+1" fan-out for every TV
        // episode this app has ever made available. Email is the least critical
        // of the four channels; it must never be able to take the others down.
        try {
          await emailService.sendTVShowAvailableEmail({
            toEmail: row.email,
            toName: row.username,
            toUserId: row.user_id,
            toUsername: row.username,
            requestId: request.id.toString(),
            tvShowId: showTmdbId,
            tvShowTitle: showTitle,
            tvShowOverview: row.show_overview,
            tvShowPoster: tvShowPoster,
            tvShowBackground: tvShowBackground,
            tvShowRating: row.vote_average,
            tvShowGenres: [],
            tvShowContentRating: row.content_rating,
            tvShowEpisodes: seasonNumber && episodeNumber ? { [seasonNumber]: [episodeNumber] } : {},
            firstAirDate: firstAirDate
          });
        } catch (emailError) {
          logger.error(`${context}: Failed to send TV show available email for request ${request.id}:`, emailError);
        }
      } else {
        logger.info(`${context}: No email address for user ${row.username}, skipping TV show email notification`);
      }

      if (!ownerRecentlyNotified) {
        await pushNotificationService.sendMediaAvailableNotification({
          mediaTitle: showTitle,
          mediaType: 'tvshow',
          mediaYear: mediaYear,
          mediaId: showTmdbId,
          requestId: request.id.toString(),
          userId: row.user_id,
          episodeDetails,
          seasonNumber: seasonNumber ?? undefined,
          episodeNumbers: episodeNumber ? [episodeNumber] : undefined
        });
      }

      // Fan-out availability notification to followers (users who "+1"d this show request)
      try {
        if (showTmdbId) {
          await notifyShowFollowers(
            this.pool,
            {
              showTmdbId,
              title: showTitle,
              year: mediaYear ? parseInt(mediaYear, 10) : undefined,
              ownerId: row.user_id,
              requestId: request.id.toString(),
            },
            pushNotificationService,
          );
        }
      } catch (error) {
        logger.warn(`${context}: show follower fan-out failed for request ${request.id}:`, error);
      }

      logger.info(`${context}: Queued TV show available notifications for ${row.username}: "${showTitle}"`);
    } catch (error) {
      logger.error(`${context}: Failed to send TV show notifications for request ${request.id}:`, error);
    }
  }

  /**
   * Check and update requests with detailed individual results for each movie
   */
  async checkAndUpdateRequestsWithDetails(
    statuses: string[], 
    context: string = 'detailed availability check'
  ): Promise<DetailedAvailabilityCheckResult> {
    try {
      // Get all requests with specified statuses that aren't archived (include poster_path)
      // Include requests with status='available' but plex_available=false (downloaded but not yet scanned by Plex)
      const query = `
        SELECT r.id, r.tmdb_id, r.title, r.status, r.release_date, r.year, r.imdb_id, r.poster_path, r.plex_available, u.username as requested_by
        FROM requests r
        JOIN users u ON r.user_id = u.id
        WHERE (
            r.status = ANY($1)
            OR (r.status = 'available' AND r.plex_available = false)
          )
          AND r.archived_at IS NULL
        ORDER BY r.requested_at DESC
      `;
      
      const result = await this.pool.query(query, [statuses]);
      const requests = result.rows;
      
      if (requests.length === 0) {
        logger.info(`${context}: No requests with status(es) [${statuses.join(', ')}] found`);
        return {
          summary: {
            checkedCount: 0,
            updatedCount: 0,
            movies: { total: 0, found: 0, updated: 0 },
            tvShows: { total: 0, found: 0, updated: 0 }
          },
          results: []
        };
      }

      logger.info(`${context}: Found ${requests.length} requests with status(es) [${statuses.join(', ')}] to check for Plex availability`);
      
      let checkedCount = 0;
      let updatedCount = 0;
      const results: ContentCheckResult[] = [];
      
      for (const request of requests) {
        try {
          const title = request.title;
          const year = extractYearFromRequest(request);

          logger.debug(`${context}: Checking "${title}" (${year || 'no year'}) against Plex...`);

          const isAvailable = await plexSearchService.isMovieAvailable(title, year, request.tmdb_id);
          checkedCount++;
          
          let movieResult: ContentCheckResult;
          
          if (isAvailable) {
            // Update status to 'available'
            await this.updateRequestToAvailable(request, context);
            updatedCount++;
            
            movieResult = {
              id: request.id.toString(),
              title: request.title,
              year: year,
              status: 'found',
              previousStatus: request.status,
              newStatus: 'available',
              posterPath: request.poster_path,
              type: 'movie'
            };

            logger.info(`${context}: "${title}" found on Plex and updated to available`);
          } else {
            movieResult = {
              id: request.id.toString(),
              title: request.title,
              year: year,
              status: 'not_found',
              previousStatus: request.status,
              posterPath: request.poster_path,
              type: 'movie'
            };

            logger.debug(`${context}: "${title}" not found on Plex, status remains '${request.status}'`);
          }
          
          results.push(movieResult);
          
        } catch (error) {
          logger.error(`${context}: Error checking request ${request.id}:`, error);
          checkedCount++;

          const errorResult: ContentCheckResult = {
            id: request.id.toString(),
            title: request.title,
            year: extractYearFromRequest(request),
            status: 'error',
            errorMessage: error instanceof Error ? error.message : 'Unknown error',
            previousStatus: request.status,
            posterPath: request.poster_path,
            type: 'movie'
          };

          results.push(errorResult);
        }
      }

      logger.info(`${context} completed: ${checkedCount} requests checked, ${updatedCount} statuses updated`);
      
      // Calculate breakdown stats
      const movieResults = results.filter(r => r.type === 'movie');
      const tvResults = results.filter(r => r.type === 'tv_show');
      
      return { 
        summary: { 
          checkedCount, 
          updatedCount,
          movies: {
            total: movieResults.length,
            found: movieResults.filter(r => r.status === 'found').length,
            updated: movieResults.filter(r => r.status === 'found').length
          },
          tvShows: {
            total: tvResults.length,
            found: tvResults.filter(r => r.status === 'found').length,
            updated: tvResults.filter(r => r.status === 'found').length
          }
        },
        results 
      };
      
    } catch (error) {
      logger.error(`Error during ${context}:`, error);
      throw error;
    }
  }

  /**
   * Check and update both movies and TV shows with detailed individual results
   */
  async checkAndUpdateAllRequestsWithDetails(
    statuses: string[],
    context: string = 'detailed availability check'
  ): Promise<DetailedAvailabilityCheckResult> {
    try {
      logger.info(`${context}: Starting comprehensive availability check for both movies and TV shows...`);
      
      // Get all requests (movies and episodes) from unified table
      // Include episodes with status='available' but plex_available=false (downloaded but not yet scanned by Plex)
      const query = `
        SELECT r.id, r.tmdb_id, r.title, r.status, r.content_type, r.release_date, r.year, r.imdb_id, r.poster_path,
               r.show_id, r.season_number, r.episode_number, r.episode_title, r.plex_available, r.episode_air_date,
               u.username as requested_by,
               tv.show_title, tv.first_air_date, tv.poster_path as tv_poster_path
        FROM requests r
        JOIN users u ON r.user_id = u.id
        LEFT JOIN tv_shows tv ON r.show_id = tv.id
        WHERE (
            r.status = ANY($1)
            OR (r.status = 'available' AND r.plex_available = false)
          )
          AND r.archived_at IS NULL
        ORDER BY r.requested_at DESC
      `;
      
      const result = await this.pool.query(query, [statuses]);
      const allRequests = result.rows;
      
      // Separate into movies and episodes for reporting
      // Note: Legacy movie requests have content_type as NULL or empty, treat those as movies
      const movieRequests = allRequests.filter(r => !r.content_type || r.content_type === 'movie');
      const episodeRequests = allRequests.filter(r => r.content_type === 'episode');

      logger.info(`${context}: Found ${movieRequests.length} movie requests and ${episodeRequests.length} episode requests to check`);
      
      let totalChecked = 0;
      let totalUpdated = 0;
      let moviesFound = 0;
      let moviesUpdated = 0;
      let tvShowsFound = 0;
      let tvShowsUpdated = 0;
      const allResults: ContentCheckResult[] = [];

      // Per-sweep memo so the live show walk (every season + episode) runs once
      // per show instead of once per requested episode of that show.
      const showAvailabilityCache = new Map<number, Promise<TVShowAvailability | null>>();

      // Process all requests (movies and episodes) in unified loop
      for (const request of allRequests) {
        try {
          totalChecked++;
          
          if (!request.content_type || request.content_type === 'movie') {
            // Handle movie availability
            const title = request.title;
            const year = extractYearFromRequest(request);

            logger.debug(`${context}: Checking movie "${title}" (${year || 'no year'}) against Plex (live)...`);

            const isAvailable = await this.resolveMovieAvailabilityLiveFirst(request, context);
            
            let movieResult: MovieCheckResult & { type: 'movie' };
            
            if (isAvailable) {
              await this.updateRequestToAvailable(request, context);
              totalUpdated++;
              moviesFound++;
              moviesUpdated++;
              
              movieResult = {
                id: request.id.toString(),
                title: request.title,
                year: year,
                status: 'found',
                previousStatus: request.status,
                newStatus: 'available',
                posterPath: request.poster_path,
                type: 'movie'
              };

              logger.info(`${context}: Movie "${title}" found on Plex and updated to available`);
            } else {
              movieResult = {
                id: request.id.toString(),
                title: request.title,
                year: year,
                status: 'not_found',
                previousStatus: request.status,
                posterPath: request.poster_path,
                type: 'movie'
              };

              logger.debug(`${context}: Movie "${title}" not found on Plex, status remains '${request.status}'`);
            }
            
            allResults.push(movieResult);
            
          } else if (request.content_type === 'episode') {
            // Handle episode availability
            const showTitle = request.show_title;
            const year = request.first_air_date ? new Date(request.first_air_date).getFullYear() : undefined;

            logger.debug(`${context}: Checking episode "${showTitle}" S${request.season_number}E${request.episode_number} against Plex (live)...`);

            const isAvailable = await this.resolveEpisodeAvailabilityLiveFirst(request, context, showAvailabilityCache);

            let episodeResult: TVShowCheckResult;
            
            if (isAvailable) {
              await this.updateRequestToAvailable(request, context);
              totalUpdated++;
              tvShowsFound++;
              tvShowsUpdated++;
              
              episodeResult = {
                id: request.id.toString(),
                title: showTitle,
                year: year,
                status: 'found',
                previousStatus: request.status,
                newStatus: 'available',
                posterPath: request.tv_poster_path || request.poster_path,
                type: 'tv_show',
                requestedSeasons: [request.season_number!],
                requestedEpisodes: { [request.season_number!]: [request.episode_number!] },
                availableSeasons: [request.season_number!],
                availableEpisodes: { [request.season_number!]: [request.episode_number!] },
                episodeAvailabilityDetails: `S${request.season_number}E${request.episode_number}: Available`
              };

              logger.info(`${context}: Episode "${showTitle}" S${request.season_number}E${request.episode_number} found on Plex and updated to available`);
            } else {
              episodeResult = {
                id: request.id.toString(),
                title: showTitle,
                year: year,
                status: 'not_found',
                previousStatus: request.status,
                posterPath: request.tv_poster_path || request.poster_path,
                type: 'tv_show',
                requestedSeasons: [request.season_number!],
                requestedEpisodes: { [request.season_number!]: [request.episode_number!] },
                episodeAvailabilityDetails: `S${request.season_number}E${request.episode_number}: Not Available`
              };

              logger.debug(`${context}: Episode "${showTitle}" S${request.season_number}E${request.episode_number} not found on Plex, status remains '${request.status}'`);
            }
            
            allResults.push(episodeResult);
          }
          
        } catch (error) {
          logger.error(`${context}: Error checking request ${request.id}:`, error);

          const errorResult: ContentCheckResult = {
            id: request.id.toString(),
            title: request.title,
            year: request.content_type === 'movie' ? extractYearFromRequest(request) : 
                  (request.first_air_date ? new Date(request.first_air_date).getFullYear() : undefined),
            status: 'error',
            errorMessage: error instanceof Error ? error.message : 'Unknown error',
            previousStatus: request.status,
            posterPath: request.poster_path,
            type: request.content_type === 'movie' ? 'movie' : 'tv_show'
          } as ContentCheckResult;
          
          allResults.push(errorResult);
        }
      }
      
      logger.info(`${context} completed: ${totalChecked} total requests checked, ${totalUpdated} statuses updated`);
      logger.info(`${context} breakdown: Movies: ${movieRequests.length} total, ${moviesFound} found, ${moviesUpdated} updated`);
      logger.info(`${context} breakdown: Episodes: ${episodeRequests.length} total, ${tvShowsFound} found, ${tvShowsUpdated} updated`);
      
      return {
        summary: {
          checkedCount: totalChecked,
          updatedCount: totalUpdated,
          movies: {
            total: movieRequests.length,
            found: moviesFound,
            updated: moviesUpdated
          },
          tvShows: {
            total: episodeRequests.length,
            found: tvShowsFound,
            updated: tvShowsUpdated
          }
        },
        results: allResults
      };
      
    } catch (error) {
      logger.error(`Error during ${context}:`, error);
      throw error;
    }
  }

  /**
   * Get preview of requests that would be checked for availability - UPDATED FOR UNIFIED SCHEMA
   */
  async getAvailabilityCheckPreview(statuses: string[]): Promise<{
    requests: Array<{
      id: string;
      title: string;
      year?: number;
      posterPath?: string;
      type: 'movie' | 'tv_show';
      requestedSeasons?: number[];
      requestedEpisodes?: { [seasonNumber: number]: number[] };
    }>;
    summary: {
      total: number;
      movies: { total: number };
      tvShows: { total: number };
    };
  }> {
    try {
      // Get all requests from unified table
      // Include requests with status='available' but plex_available=false (downloaded but not yet scanned by Plex)
      const query = `
        SELECT r.id, r.title, r.year, r.poster_path, r.content_type, r.plex_available,
               r.season_number, r.episode_number, r.show_id, r.episode_air_date,
               tv.show_title, tv.first_air_date, tv.poster_path as tv_poster_path
        FROM requests r
        LEFT JOIN tv_shows tv ON r.show_id = tv.id
        WHERE (
            r.status = ANY($1)
            OR (r.status = 'available' AND r.plex_available = false)
          )
          AND r.archived_at IS NULL
        ORDER BY r.requested_at DESC
      `;
      
      const result = await this.pool.query(query, [statuses]);
      const allRequests = result.rows;
      
      // Separate movies and episodes
      // Note: Legacy movie requests have content_type as NULL or empty, treat those as movies
      const movieRequests = allRequests.filter(r => !r.content_type || r.content_type === 'movie').map(row => ({
        id: row.id.toString(),
        title: row.title,
        year: row.year,
        posterPath: row.poster_path,
        type: 'movie' as const
      }));
      
      // Handle episode requests individually (don't group by show)
      const episodeRequests = allRequests.filter(r => r.content_type === 'episode').map(episode => ({
        id: episode.id.toString(),
        title: episode.show_title,
        year: episode.first_air_date ? new Date(episode.first_air_date).getFullYear() : undefined,
        posterPath: episode.tv_poster_path || episode.poster_path,
        type: 'tv_show' as const,
        requestedSeasons: [episode.season_number],
        requestedEpisodes: { [episode.season_number]: [episode.episode_number] }
      }));
      
      const allFormattedRequests = [...movieRequests, ...episodeRequests];
      
      return {
        requests: allFormattedRequests,
        summary: {
          total: allFormattedRequests.length,
          movies: { total: movieRequests.length },
          tvShows: { total: episodeRequests.length }
        }
      };
      
    } catch (error) {
      logger.error('Error getting availability check preview:', error);
      throw error;
    }
  }

  /**
   * Resolve movie availability by asking Plex live, falling back to the synced
   * `plex_movies` table only when the live query could not be made at all
   * (unconfigured, or inside the post-failure cooldown — see `canQueryLive`).
   *
   * The synced table lags a freshly added movie until the next library sync, so
   * a sync-only check reports "not found" for content that is already playable.
   * A live answer is therefore treated as authoritative — including a live "no".
   * The fallback exists purely so a Plex outage/cooldown doesn't read as
   * "nothing is available" and strand every request.
   *
   * Caveat: `isMovieAvailable` also returns a bare `false` on a per-request
   * timeout (3s default) or a swallowed per-library error, which `canQueryLive`
   * can't foresee. A slow-but-reachable Plex can thus yield a false negative
   * with no fallback. That's an accepted tradeoff here: this sweep is
   * forward-only (it writes only on a positive), so a transient miss just defers
   * detection to the next sweep rather than losing state — and the alternative,
   * falling back to the sync table on a live "no", would resurrect exactly the
   * stale-data problem live-first exists to eliminate.
   */
  private async resolveMovieAvailabilityLiveFirst(request: RequestRow, context: string): Promise<boolean> {
    const year = extractYearFromRequest(request);

    if (await plexSearchService.canQueryLive()) {
      return plexSearchService.isMovieAvailable(request.title, year, request.tmdb_id);
    }

    logger.warn(
      `${context}: Plex unreachable for live check of "${request.title}" — falling back to synced plex_movies`
    );
    return this.checkMovieInSyncDatabase(request);
  }

  /**
   * Resolve episode availability live, falling back to the id-based sync lookup.
   *
   * Unlike movies, the live episode path resolves the show by TITLE, which is
   * known to miss on Plex/TMDB title mismatches (e.g. "Schitt$ Creek" vs
   * "Schitt's Creek"). So a live "show not found" is treated as "couldn't ask"
   * — same category as an outage — and falls back to the id-based sync lookup.
   * Once the show does resolve live, its season/episode answer is authoritative.
   *
   * `showCache` memoizes the (expensive) full-show walk for the duration of one
   * sweep: `getTVShowAvailability` fetches every season and episode of the show,
   * so without this a series with N requested episodes would trigger N identical
   * walks. Callers processing many episodes MUST pass a shared, per-sweep cache;
   * omitting it (e.g. a one-off check) simply forgoes the reuse.
   */
  private async resolveEpisodeAvailabilityLiveFirst(
    request: RequestRow,
    context: string,
    showCache?: Map<number, Promise<TVShowAvailability | null>>
  ): Promise<boolean> {
    const showTitle = request.show_title;
    const seasonNumber = request.season_number;
    const episodeNumber = request.episode_number;

    if (showTitle && seasonNumber != null && episodeNumber != null && (await plexSearchService.canQueryLive())) {
      try {
        const year = request.first_air_date ? new Date(request.first_air_date).getFullYear() : undefined;

        // Memoize on the show's tmdb id (stable across its episode rows). Cache
        // the in-flight promise so concurrent episode checks coalesce onto one
        // walk; a null entry records a show that failed to resolve live so we
        // don't re-walk it, and still fall through to the id-based lookup below.
        let showAvailability: TVShowAvailability | null;
        if (showCache && request.tmdb_id) {
          let pending = showCache.get(request.tmdb_id);
          if (!pending) {
            pending = plexSearchService
              .getTVShowAvailability(showTitle, year, request.tmdb_id)
              .catch((error) => {
                logger.warn(`${context}: Live show lookup failed for "${showTitle}" (tmdb ${request.tmdb_id}):`, error);
                return null;
              });
            showCache.set(request.tmdb_id, pending);
          }
          showAvailability = await pending;
        } else {
          showAvailability = await plexSearchService.getTVShowAvailability(showTitle, year, request.tmdb_id);
        }

        if (showAvailability?.isAvailable) {
          const season = showAvailability.availableSeasons?.[seasonNumber];
          return season?.availableEpisodes?.[episodeNumber]?.isAvailable === true;
        }

        logger.debug(
          `${context}: Show "${showTitle}" did not resolve live (possible title mismatch) — falling back to id-based sync lookup`
        );
      } catch (error) {
        logger.warn(`${context}: Live episode check failed for "${showTitle}" S${seasonNumber}E${episodeNumber}:`, error);
      }
    }

    const { isAvailable } = await resolveEpisodeAvailabilityByTmdbId(
      this.pool,
      request.tmdb_id,
      seasonNumber!,
      episodeNumber!,
      request.episode_air_date
    );
    return isAvailable;
  }

  /**
   * Check if a movie is available in the Plex sync database
   * Uses the same approach as the watch status endpoint
   */
  private async checkMovieInSyncDatabase(request: RequestRow): Promise<boolean> {
    try {
      // First try to find by TMDB ID if available
      if (request.tmdb_id) {
        const tmdbQuery = `
          SELECT plex_rating_key
          FROM plex_movies
          WHERE tmdb_id = $1
        `;

        const tmdbResult = await this.pool.query(tmdbQuery, [request.tmdb_id]);

        if (tmdbResult.rows.length > 0) {
          logger.debug(`AVAILABILITY CHECK: Found movie "${request.title}" with rating key "${tmdbResult.rows[0].plex_rating_key}" from Plex sync database (by TMDB ID)`);
          return true;
        }
      }

      // Fallback to title + year matching if TMDB ID didn't work
      const year = extractYearFromRequest(request);
      if (year) {
        const titleYearQuery = `
          SELECT plex_rating_key
          FROM plex_movies
          WHERE LOWER(title) = LOWER($1) AND year = $2
        `;

        const titleYearResult = await this.pool.query(titleYearQuery, [request.title, year]);

        if (titleYearResult.rows.length > 0) {
          logger.debug(`AVAILABILITY CHECK: Found movie "${request.title}" with rating key "${titleYearResult.rows[0].plex_rating_key}" from Plex sync database (by title + year)`);
          return true;
        }
      }

      // Movie not found in sync database
      logger.debug(`AVAILABILITY CHECK: Movie "${request.title}" (${year || 'no year'}) not found in Plex sync database`);
      return false;
    } catch (error) {
      logger.error(`Error checking movie "${request.title}" in sync database:`, error);
      return false;
    }
  }

  /**
   * Get Plex movie URL from settings (simplified implementation)
   */
  private async getPlexMovieUrl(): Promise<string | undefined> {
    try {
      // This is a simplified version - the full implementation would get the actual URL from settings
      return undefined;
    } catch (error) {
      logger.error('Error getting Plex movie URL:', error);
      return undefined;
    }
  }
}

/**
 * Factory function to create availability check service instance
 */
export function createAvailabilityCheckService(pool: Pool): AvailabilityCheckService {
  return new AvailabilityCheckService(pool);
}

// Export types for use in other modules
export type { MovieCheckResult, TVShowCheckResult, ContentCheckResult, DetailedAvailabilityCheckResult, AvailabilityCheckResult };