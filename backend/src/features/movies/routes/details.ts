import { Router } from 'express';
import axios from 'axios';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import jwt from 'jsonwebtoken';
import youtubedl from 'youtube-dl-exec';
import { Movie } from '../../../shared/types/index';
import plexSearchService from '../../plex/services/plexSearchService';
import plexLibraryService from '../../plex/services/plexLibraryService';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import auditLogService from '../../admin/services/auditLogService';
import { extractYearFromRequest } from '../../../shared/utils/dateUtils';
import { createServiceLogger } from '../../../utils/logger';
import fanartService from '../../external-services/services/fanartService';
import { convertHttpToHttps } from '../../../shared/utils/httpUtils';
import { handleExternalAPIError } from '../../../shared/utils/apiErrorHandler';
import { TMDBMovie, TMDBReleaseDatesResponse } from '../types/tmdb';
import movieCacheService from '../services/movieCacheService';
import rottenTomatoesService from '../services/rottenTomatoesService';
import movieEnrichmentService from '../services/movieEnrichmentService';
import movieWatchStatusService from '../services/movieWatchStatusService';
import backdropColorService from '../services/backdropColorService';
import settingsService from '../../admin/services/settingsService';
import { selectYouTubeFormats, YtDlpFormat } from '../services/youtubeFormatSelection';
import { posterUrl, backdropUrl } from '../../../shared/tmdb/imageUrls';

const router = Router();
const logger = createServiceLogger('Movies-Details');

const apiCacheService = movieCacheService.apiCacheService;

const YTDLP_TIMEOUT_MS = 15_000;
const YOUTUBE_STREAM_TTL_SECONDS = 14_400; // 4 hours (URLs valid ~6h; conservative)
const YOUTUBE_UNAVAILABLE_TTL_SECONDS = 21 * 24 * 60 * 60; // 21 days
// "No Apple-playable format" is a softer signal than "video removed" — YouTube's
// format list can be transiently incomplete — so it expires much sooner.
const YOUTUBE_NO_PLAYABLE_FORMAT_TTL_SECONDS = 24 * 60 * 60; // 1 day

interface CachedMovieData {
  movieDetails: Movie;
  releaseDates?: { results: Array<{ iso_3166_1: string; release_dates: Array<{ certification: string }> }> };
}

function cacheYouTubeUnavailable(videoId: string, reason: string, ttlSeconds = YOUTUBE_UNAVAILABLE_TTL_SECONDS): void {
  apiCacheService.setCachedResponse('youtube_stream', { unavailable: true, reason }, videoId, undefined, ttlSeconds);
}

// Bump when the format-selection rules change. Cached stream results without
// the current version are ignored and re-extracted, so a bad pick doesn't
// outlive the fix by a full TTL. Unavailable markers are unaffected.
const YOUTUBE_STREAM_FORMAT_VERSION = 2;

interface YouTubeStreamResult {
  formatVersion?: number;
  url: string;
  expiresIn: number;
  videoUrl?: string;
  audioUrl?: string;
  quality?: string;
}


router.get('/enrich/:movieId', authenticateToken, async (req, res) => {
  const { movieId } = req.params;
  const user = (req as AuthenticatedRequest).user;
  
  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    logger.error('❌ Backend: TMDB API key not configured for enrichment');
    return res.status(500).json({ error: 'TMDB API key not configured' });
  }

  try {
    // Get basic movie info and release dates (both cached independently).
    // TMDB returns release dates on the movie response via append_to_response,
    // so a cold cache costs one request here instead of two.
    const releaseDatesCacheKey = `release_dates_${movieId}`;
    let movie = movieCacheService.getCachedTMDBMovie(movieId) as TMDBMovie | null;
    let releaseDatesData = movieCacheService.getCachedTMDBSearch(releaseDatesCacheKey) as TMDBReleaseDatesResponse | null;

    if (!movie || !releaseDatesData) {
      const movieResponse = await tmdbGet(`/movie/${movieId}`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US',
          append_to_response: 'release_dates'
        }
      });
      const { release_dates: appendedReleaseDates, ...movieDetails } = movieResponse.data;

      if (!movie) {
        movie = movieDetails as TMDBMovie;
        movieCacheService.cacheTMDBMovie(movieId, movie);
      }
      if (!releaseDatesData) {
        releaseDatesData = (appendedReleaseDates ?? { results: [] }) as TMDBReleaseDatesResponse;
        movieCacheService.cacheTMDBSearch(releaseDatesCacheKey, releaseDatesData);
      }
    }
    const releaseYear = extractYearFromRequest(movie);
    
    // Check Plex availability
    let isAvailable = false;
    let isManualOverride = false;
    let backgroundSquare: string | null = null;
    let clearLogo: string | null = null;
    let ultrablurColors: { topLeft: string; topRight: string; bottomRight: string; bottomLeft: string } | null = null;
    try {
      const plexCheck = await pool.query(
        'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
        [parseInt(movieId)]
      );
      if (plexCheck.rows.length > 0) {
        isAvailable = plexCheck.rows[0].is_available;
        isManualOverride = true;
      } else {
        isAvailable = await plexSearchService.isMovieAvailable(movie.title, releaseYear, parseInt(movieId));
        isManualOverride = false;
      }

      // Get backgroundSquare, clearLogo, and art_url from plex_movies table if available
      // Also use as definitive availability fallback - if movie exists in plex_movies with is_active=true, it's on Plex
      const plexMovieResult = await pool.query(
        'SELECT background_square_url, clearlogo_url, art_url, thumb_url FROM plex_movies WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
        [parseInt(movieId)]
      );
      if (!isAvailable && !isManualOverride && plexMovieResult.rows.length > 0) {
        isAvailable = true;
        logger.info(`Plex availability detected via plex_movies table for movie ${movieId}`);
      }
      // Get request host for auto-detecting correct proxy URL (mobile device support)
      const requestHost = req.get('host');
      if (plexMovieResult.rows.length > 0) {
        if (plexMovieResult.rows[0].background_square_url) {
          backgroundSquare = convertHttpToHttps(plexMovieResult.rows[0].background_square_url, requestHost);
          logger.debug(`✅ Found backgroundSquare for movie ${movieId}: ${backgroundSquare ? backgroundSquare.substring(0, 50) : 'null'}...`);
        } else {
          logger.debug(`ℹ️ No backgroundSquare found in database for movie ${movieId} (tmdb_id: ${movieId})`);
        }
        if (plexMovieResult.rows[0].clearlogo_url) {
          clearLogo = convertHttpToHttps(plexMovieResult.rows[0].clearlogo_url, requestHost);
          logger.debug(`✅ Found clearLogo for movie ${movieId}: ${clearLogo ? clearLogo.substring(0, 50) : 'null'}...`);
        } else {
          logger.debug(`ℹ️ No clearLogo found in database for movie ${movieId} (tmdb_id: ${movieId})`);
        }
      } else {
        logger.debug(`ℹ️ No Plex movie data found in database for movie ${movieId} (tmdb_id: ${movieId})`);
      }

      // Fetch UltraBlur colors from Plex Media Server
      // Try database URLs first, then fall back to live search ratingKey
      let ultrablurSourcePath: string | null = null;
      const dbSourceUrl = plexMovieResult.rows[0]?.art_url || plexMovieResult.rows[0]?.thumb_url || plexMovieResult.rows[0]?.background_square_url;
      if (dbSourceUrl) {
        ultrablurSourcePath = new URL(dbSourceUrl, 'http://localhost').pathname;
        logger.info(`🎨 UltraBlur: using DB source for movie ${movieId}: ${ultrablurSourcePath}`);
      } else if (isAvailable) {
        // Movie is on Plex (live search) but not in plex_movies — search for ratingKey
        try {
          const libraries = await plexLibraryService.getLibraries();
          const movieLibraries = libraries.filter((lib: { type: string }) => lib.type === 'movie');
          for (const library of movieLibraries) {
            const result = await plexSearchService.searchMovieInLibraryWithDetails(
              library.key, movie.title, releaseYear ?? undefined, parseInt(movieId)
            );
            if (result.found && result.movies.length > 0) {
              const ratingKey = result.movies[0].ratingKey;
              ultrablurSourcePath = `/library/metadata/${ratingKey}/thumb`;
              logger.info(`🎨 UltraBlur: using live search ratingKey=${ratingKey} for movie ${movieId}: ${ultrablurSourcePath}`);
              break;
            }
          }
        } catch (searchError) {
          logger.info(`🎨 UltraBlur: live search fallback failed for movie ${movieId}`);
        }
      }
      if (ultrablurSourcePath) {
        try {
          const plexServerUrl = await configHelper.getPlexServerUrl();
          const plexToken = await configHelper.getPlexToken();
          logger.info(`🎨 UltraBlur: path=${ultrablurSourcePath}, plexServerUrl=${plexServerUrl ? 'set' : 'MISSING'}, plexToken=${plexToken ? 'set' : 'MISSING'}`);
          if (plexServerUrl && plexToken) {
            const ultrablurUrl = `${plexServerUrl}/services/ultrablur/colors`;
            logger.info(`🎨 UltraBlur: fetching ${ultrablurUrl}?url=${ultrablurSourcePath}`);
            const ultrablurResponse = await axios.get(ultrablurUrl, {
              params: { url: ultrablurSourcePath, 'X-Plex-Token': plexToken },
              timeout: 3000
            });
            logger.info(`🎨 UltraBlur: response status=${ultrablurResponse.status}, data keys=${Object.keys(ultrablurResponse.data || {}).join(',')}`);
            const colors = ultrablurResponse.data?.MediaContainer?.UltraBlurColors?.[0];
            if (colors) {
              ultrablurColors = {
                topLeft: colors.topLeft,
                topRight: colors.topRight,
                bottomRight: colors.bottomRight,
                bottomLeft: colors.bottomLeft
              };
              logger.info(`🎨 UltraBlur: SUCCESS for movie ${movieId} — TL=${colors.topLeft} TR=${colors.topRight} BL=${colors.bottomLeft} BR=${colors.bottomRight}`);
            } else {
              logger.info(`🎨 UltraBlur: no colors in response for movie ${movieId}. Raw MediaContainer: ${JSON.stringify(ultrablurResponse.data?.MediaContainer)?.substring(0, 200)}`);
            }
          }
        } catch (ultrablurError: any) {
          logger.info(`🎨 UltraBlur: FAILED for movie ${movieId}: ${ultrablurError.message || ultrablurError}`);
          // Non-critical - continue without ultrablur colors
        }
      } else {
        logger.info(`🎨 UltraBlur: skipped for movie ${movieId} — no image source found (plex_movies rows=${plexMovieResult.rows.length}, isAvailable=${isAvailable})`);
      }
    } catch (error) {
      logger.error('Error checking Plex availability:', error);
      isAvailable = false;
      isManualOverride = false;
    }

    // Fallback: extract colors from TMDB backdrop when Plex UltraBlur unavailable
    if (!ultrablurColors && movie.backdrop_path) {
      ultrablurColors = await backdropColorService.getColors(parseInt(movieId), movie.backdrop_path);
      if (ultrablurColors) {
        logger.debug(`🎨 Backdrop fallback: extracted colors for movie ${movieId}`);
      }
    }

    // Fallback to Fanart.tv if Plex doesn't have clearLogo or backgroundSquare
    // Fanart.tv results are cached in media_image_cache table
    if (!clearLogo || !backgroundSquare) {
      try {
        const fanartImages = await fanartService.getMovieImages(parseInt(movieId));
        if (fanartImages) {
          if (!clearLogo && fanartImages.clearLogo) {
            clearLogo = fanartImages.clearLogo;
            logger.debug(`✅ Found clearLogo from Fanart.tv for movie ${movieId}`);
          }
          if (!backgroundSquare && fanartImages.background) {
            backgroundSquare = fanartImages.background;
            logger.debug(`✅ Found backgroundSquare from Fanart.tv for movie ${movieId}`);
          }
        }
      } catch (fanartError) {
        logger.debug(`Fanart.tv fallback failed for movie ${movieId}:`, fanartError);
        // Non-critical - continue without Fanart.tv images
      }
    }

    // Final fallback: Use TMDB backdrop_path as backgroundSquare when we have a clearLogo but no background
    // This ensures the clearLogo can be displayed (it requires a background to overlay on)
    if (clearLogo && !backgroundSquare && movie.backdrop_path) {
      backgroundSquare = backdropUrl(movie.backdrop_path, 'w1280')!;
      logger.debug(`✅ Using TMDB backdrop as backgroundSquare fallback for movie ${movieId}`);
    }

    // Update any downloading requests if movie is now available
    if (!isManualOverride && releaseYear) {
      await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear.toString(), isAvailable);
    }
    
    // Release dates were fetched and cached alongside the movie details above.

    // Skip Rotten Tomatoes in main enrichment for performance
    // Client will fetch RT ratings separately via /enrich/:movieId/rotten-tomatoes

    // Extract US content rating
    let contentRating: string | undefined;
    const usRelease = releaseDatesData.results?.find((result: { iso_3166_1: string }) => result.iso_3166_1 === 'US');
    if (usRelease && usRelease.release_dates && usRelease.release_dates.length > 0) {
      const certifiedRelease = usRelease.release_dates.find((release: { certification: string }) => release.certification && release.certification.trim() !== '');
      contentRating = certifiedRelease?.certification || undefined;
    }
    
    // Get watch status if user has Plex token and movie is available
    let watchStatus = null;
    if (user?.plexToken && isAvailable) {
      watchStatus = await movieWatchStatusService.getMovieWatchStatus(parseInt(movieId), movie.title, releaseYear?.toString() || null, user.plexToken);
    }

    // Fetch watch providers (streaming services) for US region
    let watchProviders: Array<{ id: number; name: string; logo_path: string | null }> = [];
    try {
      const watchProvidersCacheKey = `watch_providers_${movieId}`;
      let watchProvidersData = movieCacheService.getCachedTMDBSearch(watchProvidersCacheKey) as { results?: { US?: { flatrate?: Array<{ provider_id: number; provider_name: string; logo_path: string | null }> } } } | null;
      
      if (!watchProvidersData) {
        const watchProvidersResponse = await tmdbGet(`/movie/${movieId}/watch/providers`, {
          params: {
            api_key: TMDB_API_KEY
          }
        });
        watchProvidersData = watchProvidersResponse.data;
        
        // Cache the watch providers
        movieCacheService.cacheTMDBSearch(watchProvidersCacheKey, watchProvidersData);
      }
      
      // Extract US flatrate (subscription streaming) providers
      const usProviders = watchProvidersData?.results?.US?.flatrate;
      if (usProviders && Array.isArray(usProviders)) {
        watchProviders = usProviders.map((provider: { provider_id: number; provider_name: string; logo_path: string | null }) => ({
          id: provider.provider_id,
          name: provider.provider_name,
          logo_path: provider.logo_path
        }));
      }
    } catch (error) {
      // Watch providers are optional, continue without them
      logger.debug(`Failed to fetch watch providers for movie ${movieId}:`, error);
    }

    const enrichmentResult = {
      movieId: parseInt(movieId),
      isAvailableOnPlex: isAvailable,
      isManualOverride: isManualOverride,
      imdb_id: movie.imdb_id,
      rotten_tomatoes: undefined, // Will be fetched separately for performance
      content_rating: contentRating,
      release_date: movie.release_date,
      // Live TMDB rating/popularity. `requests.vote_average` is only ever written
      // at request-creation time, so a film requested before release keeps that
      // moment's genuine 0 forever. The client card renders
      // `{...request.movie, ...enrichmentData}`, making this the only path that
      // can refresh it. `?? 0` keeps the key present (and numeric) rather than
      // letting `res.json` strip an `undefined` — a missing key would silently
      // fall back to the stale stored value.
      vote_average: movie.vote_average ?? 0,
      popularity: movie.popularity ?? 0,
      backdrop_path: movie.backdrop_path,
      backgroundSquare: backgroundSquare,
      clearLogo: clearLogo,
      watch_providers: watchProviders,
      watchStatus: watchStatus ? {
        isWatched: watchStatus.isWatched,
        viewCount: watchStatus.viewCount || 0,
        plexRatingKey: watchStatus.plexRatingKey
      } : null,
      ultrablurColors: ultrablurColors
    };

    res.json(enrichmentResult);
  } catch (error) {
    const errorMessage = axios.isAxiosError(error)
      ? `TMDB API error: ${error.response?.status} ${error.response?.statusText || error.message}`
      : error instanceof Error ? error.message : 'Unknown error';
    logger.error(`❌ Backend: Error enriching movie ${movieId}:`, errorMessage);
    // Preserve the upstream's transient-vs-fatal distinction (429 stays 429)
    // instead of flattening everything to 500.
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});
router.get('/enrich/:movieId/rotten-tomatoes', authenticateToken, async (req, res) => {
  const { movieId } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(500).json({ error: 'TMDB API key not configured' });
  }

  try {
    // Get movie info from cache or TMDB
    let movie = movieCacheService.getCachedTMDBMovie(movieId) as TMDBMovie | null;

    if (!movie) {
      const movieResponse = await tmdbGet(`/movie/${movieId}`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      });
      movie = movieResponse.data as TMDBMovie;
      movieCacheService.cacheTMDBMovie(movieId, movie);
    }

    // Fetch Rotten Tomatoes ratings if IMDB ID is available
    let rottenTomatoesRatings: { critics_score?: number; audience_score?: number } | undefined;
    if (movie.imdb_id) {
      rottenTomatoesRatings = await rottenTomatoesService.fetchRatings(movie.imdb_id);
    }

    res.json({
      movieId: parseInt(movieId),
      rotten_tomatoes: rottenTomatoesRatings
    });
  } catch (error) {
    const errorMessage = axios.isAxiosError(error)
      ? `Error: ${error.response?.status} ${error.response?.statusText || error.message}`
      : error instanceof Error ? error.message : 'Unknown error';
    logger.error(`❌ Backend: Error fetching Rotten Tomatoes for movie ${movieId}:`, errorMessage);
    return res.status(500).json({ error: 'Failed to fetch Rotten Tomatoes ratings' });
  }
});
// YouTube stream URL extraction — must be before /:id to avoid greedy param match
router.get('/youtube/:videoId/stream', authenticateToken, async (req, res) => {
  const { videoId } = req.params;

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'Invalid YouTube video ID' });
  }

  try {
    // Check cache first
    const cached = await apiCacheService.getCachedResponse('youtube_stream', videoId) as YouTubeStreamResult | { unavailable: true; reason: string } | null;
    if (cached) {
      if ('unavailable' in cached && cached.unavailable) {
        return res.status(404).json({ error: 'Video not available' });
      }
      const { formatVersion, ...cachedResult } = cached as YouTubeStreamResult;
      if (formatVersion === YOUTUBE_STREAM_FORMAT_VERSION) {
        return res.json(cachedResult);
      }
      // Stale selection rules: fall through and re-extract.
    }

    const url = `https://www.youtube.com/watch?v=${videoId}`;

    const info = await youtubedl(url, {
      dumpSingleJson: true,
      noCheckCertificates: true,
      noWarnings: true,
    }, { timeout: YTDLP_TIMEOUT_MS }) as { formats: YtDlpFormat[] };

    const { muxed: chosenMuxed, video: chosenVideo, audio: chosenAudio } = selectYouTubeFormats(info.formats || []);

    if (!chosenMuxed?.url && !chosenVideo?.url) {
      cacheYouTubeUnavailable(videoId, 'No Apple-playable (H.264/AAC, progressive) stream found', YOUTUBE_NO_PLAYABLE_FORMAT_TTL_SECONDS);
      return res.status(404).json({ error: 'No playable stream found for this video' });
    }

    const result: YouTubeStreamResult = {
      url: chosenMuxed?.url || chosenVideo?.url || '',
      expiresIn: YOUTUBE_STREAM_TTL_SECONDS
    };

    if (chosenVideo?.url && chosenAudio?.url) {
      result.videoUrl = chosenVideo.url;
      result.audioUrl = chosenAudio.url;
      result.quality = chosenVideo.height ? `${chosenVideo.height}p` : undefined;
    }

    // Cache with TTL matching stream URL expiry (fire-and-forget; failure logged internally)
    apiCacheService.setCachedResponse('youtube_stream', { ...result, formatVersion: YOUTUBE_STREAM_FORMAT_VERSION }, videoId, undefined, YOUTUBE_STREAM_TTL_SECONDS);

    res.json(result);
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
    const msg = err.stderr || err.message || '';
    logger.error(`Failed to extract stream for YouTube video ${videoId}:`, msg);
    if (/not available|Video unavailable|Private video/i.test(msg)) {
      cacheYouTubeUnavailable(videoId, msg.slice(0, 200));
      return res.status(404).json({ error: 'Video not available' });
    }
    return res.status(503).json({ error: 'Failed to extract stream URL' });
  }
});

router.get('/:id', async (req, res) => {
  const { id } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    let movieData = await movieCacheService.getCachedTMDBMovieDetails(id) as CachedMovieData | null;
    let response: { data: Movie }, releaseDatesResponse: { data: { results: Array<{ iso_3166_1: string; release_dates: Array<{ certification: string }> }> } };

    if (!movieData) {
      // One request, not two — TMDB appends release dates to the movie
      // response. The cached shape below is unchanged, so cache entries
      // written before this change still deserialize correctly.
      const detailResponse = await tmdbGet(`/movie/${id}`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US',
          append_to_response: 'release_dates'
        }
      });
      const { release_dates: appendedReleaseDates, ...movieDetails } = detailResponse.data;

      response = { data: movieDetails as Movie };
      releaseDatesResponse = { data: appendedReleaseDates ?? { results: [] } };

      movieData = {
        movieDetails: response.data,
        releaseDates: releaseDatesResponse.data
      };
      await movieCacheService.cacheTMDBMovieDetails(id, movieData);
    } else {
      // Extract the cached data with safety checks
      response = { data: movieData.movieDetails };
      releaseDatesResponse = { 
        data: movieData.releaseDates || { results: [] }
      };
    }

    // Refuse adult titles when the global filter is on. The route used to
    // happily return whatever TMDB id was asked for, so a stale / mis-
    // matched id from a Plex library item could surface adult content in
    // the iOS movie detail page even though the same setting is filtering
    // discovery shelves. `Movie` (shared/types) doesn't surface the adult
    // flag, but the underlying TMDB v3 payload does.
    const filterAdultContent = await settingsService.shouldFilterAdultContent();
    const isAdultMovie = (response.data as unknown as { adult?: boolean })?.adult === true;
    if (filterAdultContent && isAdultMovie) {
      logger.warn(`Refused adult movie detail request for tmdb_id=${id} (filter on)`);
      return res.status(404).json({
        error: 'not_found',
        details: 'Movie not found.'
      });
    }

    const releaseYear = extractYearFromRequest(response.data);

    // Check Plex availability - first check database, then fallback to PlexService
    let isAvailable = false;
    let isManualOverride = false;
    let backgroundSquare: string | null = null;
    let clearLogo: string | null = null;
    try {
      const plexCheck = await pool.query('SELECT is_available FROM plex_availability WHERE tmdb_id = $1', [id]);
      if (plexCheck.rows.length > 0) {
        isAvailable = plexCheck.rows[0].is_available;
        isManualOverride = true;
        logger.info(`📊 Database Plex check for "${response.data?.title || 'Unknown Movie'}": ${isAvailable}`);
      } else {
        isAvailable = await plexSearchService.isMovieAvailable(response.data?.title || '', releaseYear, parseInt(id));
        
        // Update any downloading requests if movie is now available
        if (releaseYear) {
          await movieEnrichmentService.updateDownloadingRequestsIfAvailable(response.data?.title || '', releaseYear.toString(), isAvailable);
        }
      }
      
      // Get backgroundSquare and clearLogo from plex_movies table if available
      // Also use as definitive availability fallback - if movie exists in plex_movies with is_active=true, it's on Plex
      const plexMovieResult = await pool.query(
        'SELECT background_square_url, clearlogo_url FROM plex_movies WHERE tmdb_id = $1 AND is_active = true LIMIT 1',
        [id]
      );
      if (!isAvailable && !isManualOverride && plexMovieResult.rows.length > 0) {
        isAvailable = true;
        logger.info(`Plex availability detected via plex_movies table for movie ${id}`);
      }
      // Get request host for auto-detecting correct proxy URL (mobile device support)
      const requestHost = req.get('host');
      if (plexMovieResult.rows.length > 0) {
        if (plexMovieResult.rows[0].background_square_url) {
          backgroundSquare = convertHttpToHttps(plexMovieResult.rows[0].background_square_url, requestHost);
          logger.debug(`✅ Found backgroundSquare for movie ${id}: ${backgroundSquare ? backgroundSquare.substring(0, 50) : 'null'}...`);
        } else {
          logger.debug(`ℹ️ No backgroundSquare found in database for movie ${id} (tmdb_id: ${id})`);
        }
        if (plexMovieResult.rows[0].clearlogo_url) {
          clearLogo = convertHttpToHttps(plexMovieResult.rows[0].clearlogo_url, requestHost);
          logger.debug(`✅ Found clearLogo for movie ${id}: ${clearLogo ? clearLogo.substring(0, 50) : 'null'}...`);
        } else {
          logger.debug(`ℹ️ No clearLogo found in database for movie ${id} (tmdb_id: ${id})`);
        }
      } else {
        logger.debug(`ℹ️ No Plex movie data found in database for movie ${id} (tmdb_id: ${id})`);
      }
    } catch (error) {
      logger.error('Error checking Plex availability:', error);
      isAvailable = false;
    }

    // Fallback to Fanart.tv if Plex doesn't have clearLogo or backgroundSquare
    // Fanart.tv results are cached in media_image_cache table
    if (!clearLogo || !backgroundSquare) {
      try {
        const fanartImages = await fanartService.getMovieImages(parseInt(id));
        if (fanartImages) {
          if (!clearLogo && fanartImages.clearLogo) {
            clearLogo = fanartImages.clearLogo;
            logger.debug(`✅ Found clearLogo from Fanart.tv for movie ${id}`);
          }
          if (!backgroundSquare && fanartImages.background) {
            backgroundSquare = fanartImages.background;
            logger.debug(`✅ Found backgroundSquare from Fanart.tv for movie ${id}`);
          }
        }
      } catch (fanartError) {
        logger.debug(`Fanart.tv fallback failed for movie ${id}:`, fanartError);
        // Non-critical - continue without Fanart.tv images
      }
    }

    // Final fallback: Use TMDB backdrop_path as backgroundSquare when we have a clearLogo but no background
    // This ensures the clearLogo can be displayed (it requires a background to overlay on)
    if (clearLogo && !backgroundSquare && response.data?.backdrop_path) {
      backgroundSquare = backdropUrl(response.data.backdrop_path, 'w1280')!;
      logger.debug(`✅ Using TMDB backdrop as backgroundSquare fallback for movie ${id}`);
    }

    // Fetch Rotten Tomatoes ratings if IMDB ID is available
    const rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(response.data?.imdb_id);

    // Extract US content rating
    let contentRating: string | undefined;
    const usRelease = releaseDatesResponse.data?.results?.find((result: { iso_3166_1: string }) => result.iso_3166_1 === 'US');
    if (usRelease && usRelease.release_dates && usRelease.release_dates.length > 0) {
      const certifiedRelease = usRelease.release_dates.find((release: { certification: string }) => release.certification && release.certification.trim() !== '');
      contentRating = certifiedRelease?.certification || undefined;
    }

    const movie: Movie = {
      id: response.data?.id || 0,
      title: response.data?.title || '',
      overview: response.data?.overview || '',
      poster_path: posterUrl(response.data?.poster_path) ?? null,
      backdrop_path: backdropUrl(response.data?.backdrop_path, 'w1280') ?? null,
      release_date: response.data?.release_date || '',
      vote_average: response.data?.vote_average ?? 0,
      genre_ids: response.data?.genres ? response.data.genres.map((g: { id: number }) => g.id) : [],
      runtime: response.data?.runtime,
      genres: response.data?.genres || [],
      tagline: response.data?.tagline,
      imdb_id: response.data?.imdb_id,
      rotten_tomatoes: rottenTomatoesRatings,
      content_rating: contentRating,
      popularity: response.data?.popularity,
      isAvailableOnPlex: isAvailable,
      isManualOverride: isManualOverride,
      production_companies: response.data?.production_companies || [],
      backgroundSquare: backgroundSquare,
      clearLogo: clearLogo
    };

    // Log movie view event if user is authenticated
    const authHeader = req.headers.authorization;
    if (authHeader) {
      try {
        const token = authHeader.replace('Bearer ', '');
        const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number; username: string };
        const requestContext = auditLogService.extractRequestContext(req);
        
        await auditLogService.logEventDirect({
          user_id: decoded.userId,
          username: decoded.username,
          event_type: 'movie_view',
          event_category: 'content',
          event_data: {
            movie_id: parseInt(id),
            movie_title: movie.title,
            movie_year: extractYearFromRequest(movie),
            is_available_on_plex: movie.isAvailableOnPlex
          },
          ...requestContext
        });
      } catch {
        // JWT verification failed, skip audit logging
    }
  }

    res.json(movie);
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      logger.error('Error fetching movie details: movie not found');
      return res.status(404).json({ error: 'Movie not found' });
    }
    // Transient upstream conditions (TMDB 429/5xx/timeout) must not be
    // reported as a server error — a 429 answered with 500 is what made
    // throttling look like an outage to callers and to PlexDrop.
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});
router.get('/:id/credits', async (req, res) => {
  const { id } = req.params;

  try {
    const cachedCredits = await movieCacheService.getCachedTMDBMovieCredits(id);
    if (cachedCredits) {
      return res.json(cachedCredits);
    }

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      return res.status(503).json({
        error: 'TMDB service unavailable',
        details: 'TMDB API key not configured'
      });
    }

    const response = await tmdbGet(`/movie/${id}/credits`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US'
      }
    });

    const credits = {
      cast: response.data.cast || [],
      crew: response.data.crew || []
    };
    await movieCacheService.cacheTMDBMovieCredits(id, credits);

    res.json(credits);
  } catch (error) {
    logger.error('Error fetching movie credits:', error);
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return res.status(404).json({ error: 'Movie credits not found' });
    }
    return res.status(500).json({ error: 'Failed to fetch movie credits' });
  }
});
router.get('/:id/videos', async (req, res) => {
  const { id } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({ 
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Check cache first using database
    let videosData = await apiCacheService.getCachedResponse('videos', id) as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> } | null;
    
    if (!videosData) {
      const response = await tmdbGet(`/movie/${id}/videos`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      });
      videosData = response.data as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> };
      
      // Cache the videos data in database
      await apiCacheService.setCachedResponse('videos', videosData, id);
    }

    // Filter for trailers and YouTube videos
    const trailers = videosData.results.filter(video => 
      video.type === 'Trailer' && video.site === 'YouTube'
    );

    // Sort by size (quality) and published date
    trailers.sort((a, b) => {
      // First sort by size (higher is better quality)
      if (b.size !== a.size) {
        return b.size - a.size;
      }
      // Then by published date (newer is better)
      return new Date(b.published_at || '').getTime() - new Date(a.published_at || '').getTime();
    });

    res.json({
      results: trailers.map(trailer => ({
        id: trailer.id,
        key: trailer.key,
        name: trailer.name,
        site: trailer.site,
        type: trailer.type,
        size: trailer.size,
        iso_639_1: trailer.iso_639_1,
        iso_3166_1: trailer.iso_3166_1,
        published_at: trailer.published_at
      }))
    });
  } catch (error) {
    logger.error('Error fetching movie videos:', error);
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return res.status(404).json({ error: 'Movie videos not found' });
    }
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});
router.get('/:id/extras', async (req, res) => {
  const { id } = req.params;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Reuse existing 'videos' cache - same data, different filtering
    let videosData = await apiCacheService.getCachedResponse('videos', id) as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> } | null;

    if (!videosData) {
      const response = await tmdbGet(`/movie/${id}/videos`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US'
        }
      });
      videosData = response.data as { results: Array<{ id: string; key: string; name: string; site: string; type: string; size: number; iso_639_1: string; iso_3166_1: string; published_at: string }> };

      // Cache the videos data in database
      await apiCacheService.setCachedResponse('videos', videosData, id);
    }

    // Filter for YouTube only but include ALL video types (not just Trailer)
    const extras = videosData.results.filter(video => video.site === 'YouTube');

    // Sort: Trailers first, then by type priority, then by date (newest first)
    const typeOrder = ['Trailer', 'Teaser', 'Clip', 'Featurette', 'Behind the Scenes', 'Bloopers'];
    extras.sort((a, b) => {
      const aOrder = typeOrder.indexOf(a.type) === -1 ? 999 : typeOrder.indexOf(a.type);
      const bOrder = typeOrder.indexOf(b.type) === -1 ? 999 : typeOrder.indexOf(b.type);
      if (aOrder !== bOrder) return aOrder - bOrder;
      return new Date(b.published_at || '').getTime() - new Date(a.published_at || '').getTime();
    });

    // Filter out videos known to be unavailable (cached failures)
    const availableExtras = await Promise.all(
      extras.map(async (video) => {
        const cached = await apiCacheService.getCachedResponse('youtube_stream', video.key) as { unavailable?: boolean } | null;
        return cached?.unavailable ? null : video;
      })
    );
    const filteredExtras = availableExtras.filter((v): v is NonNullable<typeof v> => v !== null);

    res.json({
      results: filteredExtras.map(video => ({
        id: video.id,
        key: video.key,
        name: video.name,
        site: video.site,
        type: video.type,
        size: video.size,
        iso_639_1: video.iso_639_1,
        iso_3166_1: video.iso_3166_1,
        published_at: video.published_at
      }))
    });
  } catch (error) {
    logger.error('Error fetching movie extras:', error);
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return res.status(404).json({ error: 'Movie extras not found' });
    }
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

export default router;
