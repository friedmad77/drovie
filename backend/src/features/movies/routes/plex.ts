import { Router } from 'express';
import axios from 'axios';
import { Movie, PlexLibrary } from '../../../shared/types/index';
import plexSearchService from '../../plex/services/plexSearchService';
import plexLibraryService from '../../plex/services/plexLibraryService';
import plexWatchlistService from '../../plex/services/plexWatchlistService';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import settingsService from '../../admin/services/settingsService';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { fetchMovieWithContentRating } from '../../../shared/tmdb/movieDetails';
import { createServiceLogger } from '../../../utils/logger';
import { filterBlockedMovies } from '../../../shared/utils/blockedContentFilter';
import { extractIdFromGuid } from '../../plex/services/plexUtils';
import movieCacheService from '../services/movieCacheService';
import { posterUrl, backdropUrl } from '../../../shared/tmdb/imageUrls';
import { convertHttpToHttps } from '../../../shared/utils/httpUtils';
import rottenTomatoesService from '../services/rottenTomatoesService';

const router = Router();
const logger = createServiceLogger('Movies-Plex');

/**
 * Per-endpoint enrichment concurrency. Secondary to the global cap inside
 * `tmdbGet`; keeps one endpoint from monopolising the shared TMDB queue.
 */
const TMDB_ENRICH_CONCURRENCY = 5;
const apiCacheService = movieCacheService.apiCacheService;


router.get('/plex/recently-added', async (req, res) => {
  try {
    // Check if refresh is requested (bypasses cache)
    const forceRefresh = req.query.refresh === 'true';

    // Check cache first (skip if refresh requested)
    if (!forceRefresh) {
      const cachedData = await apiCacheService.getCachedResponse('recently_added_plex_enriched') as Movie[] | null;
      if (cachedData && Array.isArray(cachedData) && cachedData.length > 0) {
        logger.info('📦 Serving cached recently added Plex movies (enriched)');
        const filteredMovies = await filterBlockedMovies(cachedData, 'recently added');
        return res.json({ results: filteredMovies });
      }
    } else {
      logger.info('🔄 Force refresh requested for recently added Plex movies');
    }

    const limit = parseInt(req.query.limit as string) || 20;
    const recentMovies = await plexLibraryService.getRecentlyAddedMovies(limit);

    if (recentMovies.length === 0) {
      // Cache empty result for 30 minutes
      await apiCacheService.setCachedResponse('recently_added_plex_enriched', []);
      return res.json({ results: [] });
    }

    // Look up the cached Plex thumb URLs (already proxy-converted by sync) so
    // we can prefer Plex's poster over TMDB's. When an admin changes a Plex
    // item's coverPoster via the artwork picker, the new URL needs to flow
    // through here so shelves like "Recently available for you" reflect it.
    // Without this, the shelf keeps showing the TMDB poster_path that was
    // joined in below — which never changes when Plex's selection does.
    //
    // The same query also pulls `tmdb_id`, which backstops the GUID read below.
    // It is a *lagging mirror* of the same Plex Guid — the sync service resolves
    // ids from the per-item /library/metadata endpoint, which always carries one
    // — so it covers items a previous sync already saw and nothing newer. On this
    // shelf specifically that means its hit rate is lowest on the freshest items,
    // which are exactly the ones a sync hasn't reached yet. Hence the ordering
    // below: live GUID first, this only as a fallback.
    const ratingKeys = recentMovies.map(m => m.ratingKey);
    const plexThumbsByRk = new Map<string, string>();
    const syncedTmdbIdByRk = new Map<string, number>();
    try {
      const thumbsResult = await pool.query(
        'SELECT plex_rating_key, thumb_url, tmdb_id FROM plex_movies WHERE plex_rating_key = ANY($1::text[])',
        [ratingKeys]
      );
      const requestHost = req.get('host');
      for (const row of thumbsResult.rows) {
        const proxied = convertHttpToHttps(row.thumb_url ?? null, requestHost);
        if (proxied) {
          plexThumbsByRk.set(String(row.plex_rating_key), proxied);
        }
        const syncedId = Number(row.tmdb_id);
        if (Number.isFinite(syncedId) && syncedId > 0) {
          syncedTmdbIdByRk.set(String(row.plex_rating_key), syncedId);
        }
      }
    } catch (error) {
      logger.warn('Failed to look up Plex thumb URLs for recently-added enrichment:', error);
    }

    // Get adult content filtering setting
    const filterAdultContent = await settingsService.shouldFilterAdultContent();

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    
    // Convert Plex movies to our Movie format with TMDB data
    const moviesWithTmdbData = await processWithConcurrencyLimit(
      recentMovies,
      async (plexMovie) => {
        const plexTmdbIdNum = plexMovie.tmdbId ? parseInt(plexMovie.tmdbId, 10) : NaN;
        const guidTmdbId = Number.isFinite(plexTmdbIdNum) && plexTmdbIdNum > 0 ? plexTmdbIdNum : null;
        // Second layer: a listing that arrived without a Guid still resolves via
        // the synced table rather than dropping to fuzzy title search.
        const trustedTmdbId = guidTmdbId ?? syncedTmdbIdByRk.get(String(plexMovie.ratingKey)) ?? null;
        const plexPoster = plexThumbsByRk.get(String(plexMovie.ratingKey));

        const buildBasicResult = () => ({
          id: trustedTmdbId ?? (parseInt(plexMovie.ratingKey) || 0),
          title: plexMovie.title,
          overview: plexMovie.summary || '',
          poster_path: plexPoster ?? null,
          backdrop_path: null,
          release_date: plexMovie.year ? `${plexMovie.year}-01-01` : '',
          vote_average: plexMovie.rating || 0,
          genre_ids: [] as number[],
          popularity: 0,
          isAvailableOnPlex: true,
          isManualOverride: false,
          runtime: plexMovie.duration ? Math.round(plexMovie.duration / 60000) : undefined,
          plexRatingKey: plexMovie.ratingKey
        });

        if (!TMDB_API_KEY) return buildBasicResult();

        try {
          // Prefer Plex's GUID-derived TMDB ID. Plex already matched this file
          // to an exact TMDB entry, so we skip fuzzy title search — search can
          // land on the wrong movie for sequels, foreign titles, or shared
          // subtitles, which then breaks the click-through detail page.
          if (trustedTmdbId) {
            try {
              const detailsResponse = await tmdbGet(`/movie/${trustedTmdbId}`, {
                params: {
                  api_key: TMDB_API_KEY,
                  append_to_response: 'release_dates',
                  language: 'en-US'
                }
              });
              const tmdbMovie = detailsResponse.data;

              const imdbId: string | undefined = tmdbMovie.imdb_id || undefined;
              const rottenTomatoesRatings = imdbId
                ? await rottenTomatoesService.fetchRatingsCacheOnly(imdbId)
                : undefined;

              let contentRating: string | undefined;
              const usRelease = tmdbMovie.release_dates?.results?.find(
                (r: { iso_3166_1: string }) => r.iso_3166_1 === 'US'
              );
              if (usRelease?.release_dates?.length > 0) {
                const certifiedRelease = usRelease.release_dates.find(
                  (r: { certification: string }) => r.certification && r.certification.trim() !== ''
                );
                contentRating = certifiedRelease?.certification || undefined;
              }

              return {
                id: trustedTmdbId,
                title: tmdbMovie.title,
                overview: tmdbMovie.overview,
                poster_path: plexPoster ?? posterUrl(tmdbMovie.poster_path) ?? null,
                backdrop_path: backdropUrl(tmdbMovie.backdrop_path, 'w1280') ?? null,
                release_date: tmdbMovie.release_date,
                vote_average: tmdbMovie.vote_average,
                genre_ids: (tmdbMovie.genres || []).map((g: { id: number }) => g.id),
                popularity: tmdbMovie.popularity ?? 0,
                imdb_id: imdbId,
                rotten_tomatoes: rottenTomatoesRatings,
                content_rating: contentRating,
                isAvailableOnPlex: true,
                isManualOverride: false,
                runtime: plexMovie.duration ? Math.round(plexMovie.duration / 60000) : undefined,
                plexRatingKey: plexMovie.ratingKey
              };
            } catch (error) {
              // A 404 from a *trusted* id means Plex's GUID points at a TMDB
              // entry that's been deleted or merged. Falling back to fuzzy
              // title search at that point would re-introduce the wrong-movie
              // bug the fast-path exists to prevent — return a basic result
              // (no caching wrong ids) instead.
              if (axios.isAxiosError(error) && error.response?.status === 404) {
                logger.warn(
                  `[Recently Added] TMDB id ${trustedTmdbId} (from ${guidTmdbId ? 'Plex GUID' : 'synced plex_movies row'}) returned 404 for "${plexMovie.title}" — entry deleted/merged, skipping title-search fallback`
                );
                return buildBasicResult();
              }
              logger.warn(
                `[Recently Added] TMDB lookup by id ${trustedTmdbId} failed for "${plexMovie.title}", falling back to title search:`,
                error
              );
            }
          }

          // Fallback: title search for items whose Plex GUID didn't include
          // a TMDB ID (rare — typically items that haven't been matched in
          // Plex yet). Note: this path can still pick the wrong movie if
          // TMDB's search returns the wrong title — there's no better
          // signal to use here.
          const searchResponse = await tmdbGet(`/search/movie`, {
            params: {
              api_key: TMDB_API_KEY,
              query: plexMovie.title,
              year: plexMovie.year,
              include_adult: !filterAdultContent,
              language: 'en-US'
            }
          });

          if (searchResponse.data.results && searchResponse.data.results.length > 0) {
            let tmdbMovie = searchResponse.data.results[0];

            const filteredResults = searchResponse.data.results.filter((movie: { title?: string }) => {
              const title = movie.title?.toLowerCase() || '';
              const plexTitleLower = plexMovie.title?.toLowerCase() || '';

              const excludePatterns = [
                'premiere', 'world premiere', 'screening', 'making of', 'behind the scenes',
                'documentary', 'featurette', 'special', 'trailer', 'teaser', 'event'
              ];
              const hasExcludePattern = excludePatterns.some(pattern => title.includes(pattern));

              const plexWords = plexTitleLower.split(/\s+/).filter(word => word.length > 2);
              const titleWords = title.split(/\s+/);
              const commonWords = plexWords.filter(word => titleWords.some(tWord => tWord.includes(word) || word.includes(tWord)));
              const similarityRatio = commonWords.length / Math.max(plexWords.length, 1);

              return !hasExcludePattern && similarityRatio > 0.3;
            });

            if (filteredResults.length > 0) {
              tmdbMovie = filteredResults[0];
            } else {
              logger.warn(`[Recently Added] No good TMDB match found for Plex movie "${plexMovie.title}" (${plexMovie.year}), using first result`);
            }

            let imdbId: string | undefined;
            let contentRating: string | undefined;
            let rottenTomatoesRatings: { critics_score?: number; audience_score?: number } | undefined;

            try {
              const detail = await fetchMovieWithContentRating(tmdbMovie.id, TMDB_API_KEY);

              imdbId = detail.imdbId;
              contentRating = detail.contentRating;
              if (imdbId) {
                rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
              }
            } catch (error) {
              logger.error(`Failed to fetch details for recently added movie ${tmdbMovie.id}:`, error);
            }

            return {
              id: tmdbMovie.id,
              title: tmdbMovie.title,
              overview: tmdbMovie.overview,
              poster_path: plexPoster ?? posterUrl(tmdbMovie.poster_path) ?? null,
              backdrop_path: backdropUrl(tmdbMovie.backdrop_path, 'w1280') ?? null,
              release_date: tmdbMovie.release_date,
              vote_average: tmdbMovie.vote_average,
              genre_ids: tmdbMovie.genre_ids || [],
              popularity: tmdbMovie.popularity,
              imdb_id: imdbId,
              rotten_tomatoes: rottenTomatoesRatings,
              content_rating: contentRating,
              isAvailableOnPlex: true,
              isManualOverride: false,
              runtime: plexMovie.duration ? Math.round(plexMovie.duration / 60000) : undefined,
              plexRatingKey: plexMovie.ratingKey
            };
          }

          return buildBasicResult();
        } catch (error) {
          logger.error(`Error fetching TMDB data for ${plexMovie.title}:`, error);
          return buildBasicResult();
        }
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    );

    // Cache the enriched results (before filtering blocked movies - filter dynamically on cache hit)
    await apiCacheService.setCachedResponse('recently_added_plex_enriched', moviesWithTmdbData);

    // Filter out blocked movies dynamically
    const filteredMovies = await filterBlockedMovies(moviesWithTmdbData);

    res.json({ results: filteredMovies });
  } catch (error) {
    logger.error('Error fetching recently added movies:', error);
    return res.status(500).json({ error: 'Failed to fetch recently added movies' });
  }
});
router.get('/plex/watchlist', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user?.plexToken) {
      return res.status(401).json({ error: 'Plex token required' });
    }

    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));

    const watchlistItems = await plexWatchlistService.getWatchlist(user.plexToken);

    if (watchlistItems.length === 0) {
      return res.json({ results: [], watchlistMap: {}, total: 0, page: 1, limit, totalPages: 0 });
    }

    const total = watchlistItems.length;
    const totalPages = Math.ceil(total / limit);
    const startIndex = (page - 1) * limit;
    const pageItems = watchlistItems.slice(startIndex, startIndex + limit);

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    const watchlistMap: Record<number, string> = {};

    const enrichedItems = await processWithConcurrencyLimit(
      pageItems,
      async (item) => {
        try {
          // Extract TMDB ID from Guid array
          const tmdbGuid = item.Guid?.find((g: { id: string }) => g.id?.startsWith('tmdb://'));
          const tmdbId = tmdbGuid ? parseInt(tmdbGuid.id.replace('tmdb://', ''), 10) : null;

          if (!tmdbId) {
            logger.warn(`[Watchlist] No TMDB ID for "${item.title}" - Guid: ${JSON.stringify(item.Guid)}`);
          }

          if (tmdbId && item.ratingKey) {
            watchlistMap[tmdbId] = item.ratingKey;
          }

          // Check local-Plex availability: manual override in plex_availability
          // first, then fall back to a library search via the appropriate
          // type-specific service method.
          let isAvailableOnPlex = false;
          if (tmdbId) {
            try {
              const manualResult = await pool.query(
                'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
                [tmdbId]
              );
              if (manualResult.rows.length > 0) {
                isAvailableOnPlex = manualResult.rows[0].is_available;
              } else if (item.type === 'movie') {
                isAvailableOnPlex = await plexSearchService.isMovieAvailable(
                  item.title,
                  item.year,
                  tmdbId
                );
              } else if (item.type === 'show') {
                isAvailableOnPlex = await plexSearchService.isTVShowAvailable(
                  item.title,
                  item.year
                );
              }
            } catch (error) {
              logger.error(`[Watchlist] Plex availability check failed for "${item.title}":`, error);
            }
          }

          if (!TMDB_API_KEY || !tmdbId) {
            return {
              id: tmdbId || parseInt(item.ratingKey) || 0,
              title: item.title,
              overview: item.summary || '',
              poster_path: null,
              backdrop_path: null,
              release_date: item.year ? `${item.year}-01-01` : '',
              vote_average: 0,
              genre_ids: [],
              popularity: 0,
              contentType: item.type as string,
              plexRatingKey: item.ratingKey,
              isAvailableOnPlex
            };
          }

          const isMovie = item.type === 'movie';
          const endpoint = isMovie ? `movie/${tmdbId}` : `tv/${tmdbId}`;

          const tmdbResponse = await tmdbGet(`/${endpoint}`, {
            params: {
              api_key: TMDB_API_KEY,
              language: 'en-US'
            }
          });

          const tmdbData = tmdbResponse.data;

          return {
            id: tmdbId,
            title: isMovie ? tmdbData.title : tmdbData.name,
            overview: tmdbData.overview || '',
            poster_path: posterUrl(tmdbData.poster_path) ?? null,
            backdrop_path: backdropUrl(tmdbData.backdrop_path, 'w1280') ?? null,
            release_date: isMovie ? tmdbData.release_date : tmdbData.first_air_date,
            vote_average: tmdbData.vote_average || 0,
            genre_ids: (tmdbData.genres || []).map((g: any) => g.id),
            popularity: tmdbData.popularity || 0,
            contentType: item.type as string,
            plexRatingKey: item.ratingKey,
            isAvailableOnPlex
          };
        } catch (error) {
          logger.error(`Error enriching watchlist item ${item.title}:`, error);
          return {
            id: parseInt(item.ratingKey) || 0,
            title: item.title,
            overview: item.summary || '',
            poster_path: null,
            backdrop_path: null,
            release_date: item.year ? `${item.year}-01-01` : '',
            vote_average: 0,
            genre_ids: [],
            popularity: 0,
            contentType: item.type as string,
            plexRatingKey: item.ratingKey,
            isAvailableOnPlex: false
          };
        }
      },
      { concurrency: 5 }
    );

    return res.json({ results: enrichedItems, watchlistMap, total, page, limit, totalPages });
  } catch (error) {
    logger.error('Error fetching Plex watchlist:', error);
    return res.status(500).json({ error: 'Failed to fetch watchlist' });
  }
});
router.post('/plex/watchlist/add', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user?.plexToken) {
      return res.status(401).json({ error: 'Plex token required' });
    }

    const { tmdbId, title, mediaType } = req.body;
    if (!tmdbId || !title || !mediaType) {
      return res.status(400).json({ error: 'tmdbId, title, and mediaType are required' });
    }

    // Find the Plex Discover ratingKey for this TMDB ID
    const match = await plexWatchlistService.findDiscoverRatingKey(user.plexToken, tmdbId, title, mediaType);

    if (!match) {
      return res.status(404).json({ error: 'Could not find item on Plex discover' });
    }

    const success = await plexWatchlistService.addToWatchlist(user.plexToken, match.ratingKey);

    if (!success) {
      return res.status(500).json({ error: 'Failed to add to watchlist' });
    }

    return res.json({ success: true, ratingKey: match.ratingKey });
  } catch (error) {
    logger.error('Error adding to Plex watchlist:', error);
    return res.status(500).json({ error: 'Failed to add to watchlist' });
  }
});
router.post('/plex/watchlist/remove', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user?.plexToken) {
      return res.status(401).json({ error: 'Plex token required' });
    }

    const { ratingKey } = req.body;
    if (!ratingKey) {
      return res.status(400).json({ error: 'ratingKey is required' });
    }

    const success = await plexWatchlistService.removeFromWatchlist(user.plexToken, ratingKey);

    if (!success) {
      return res.status(500).json({ error: 'Failed to remove from watchlist' });
    }

    return res.json({ success: true });
  } catch (error) {
    logger.error('Error removing from Plex watchlist:', error);
    return res.status(500).json({ error: 'Failed to remove from watchlist' });
  }
});
router.get('/plex/watchlist/check/:tmdbId', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user?.plexToken) {
      return res.status(401).json({ error: 'Plex token required' });
    }

    const tmdbId = parseInt(req.params.tmdbId, 10);
    if (isNaN(tmdbId)) {
      return res.status(400).json({ error: 'Invalid TMDB ID' });
    }

    const watchlistItems = await plexWatchlistService.getWatchlist(user.plexToken);

    for (const item of watchlistItems) {
      const tmdbIdStr = extractIdFromGuid(item.Guid as Array<{ id: string }>, 'tmdb');
      const itemTmdbId = tmdbIdStr ? parseInt(tmdbIdStr, 10) : null;

      if (itemTmdbId === tmdbId) {
        return res.json({ isOnWatchlist: true, watchlistRatingKey: item.ratingKey });
      }
    }

    return res.json({ isOnWatchlist: false, watchlistRatingKey: null });
  } catch (error) {
    logger.error('Error checking Plex watchlist:', error);
    return res.status(500).json({ error: 'Failed to check watchlist' });
  }
});
router.get('/plex/continue-watching', authenticateToken, async (req, res) => {
  try {
    const user = (req as AuthenticatedRequest).user;

    if (!user?.plexToken) {
      logger.info(`❌ CONTINUE WATCHING: User ${user?.username || user?.id} has no Plex token`);
      return res.status(401).json({ error: 'Plex token required' });
    }

    const limit = parseInt(req.query.limit as string) || 12;
    const continueWatchingItems = await plexSearchService.getContinueWatching(user.plexToken, limit);

    if (continueWatchingItems.length === 0) {
      return res.json({ results: [] });
    }

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    const filterAdultContent = await settingsService.shouldFilterAdultContent();

    // Pre-fetch authoritative TMDB IDs for each episode's parent show via
    // plex_tv_shows. The episode's own Plex GUID points at the episode's
    // TMDB entry, not the show's — using it would navigate to the wrong page.
    const showRatingKeys = Array.from(new Set(
      continueWatchingItems
        .filter(item => item.type === 'episode' && item.showRatingKey)
        .map(item => item.showRatingKey as string)
    ));
    const showTmdbIdByRk = new Map<string, number>();
    if (showRatingKeys.length > 0) {
      try {
        const result = await pool.query(
          'SELECT plex_rating_key, tmdb_id FROM plex_tv_shows WHERE plex_rating_key = ANY($1::text[]) AND tmdb_id IS NOT NULL',
          [showRatingKeys]
        );
        for (const row of result.rows) {
          showTmdbIdByRk.set(String(row.plex_rating_key), row.tmdb_id);
        }
      } catch (error) {
        logger.warn('Failed to look up TV show TMDB IDs for continue-watching enrichment:', error);
      }
    }

    // Enrich items with TMDB data
    const enrichedItems = await processWithConcurrencyLimit(
      continueWatchingItems,
      async (item) => {
        try {
          // For movies, search TMDB and enrich with full data
          if (item.type === 'movie') {
            if (!TMDB_API_KEY) {
              // Return basic data if no TMDB key
              return {
                id: parseInt(item.ratingKey) || 0,
                title: item.title,
                overview: item.summary || '',
                poster_path: null,
                backdrop_path: null,
                release_date: item.year ? `${item.year}-01-01` : '',
                vote_average: 0,
                genre_ids: [],
                popularity: 0,
                isAvailableOnPlex: true,
                isManualOverride: false,
                runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
                viewOffset: item.viewOffset,
                watchDuration: item.duration,
                lastViewedAt: item.lastViewedAt,
                contentType: 'movie' as const,
                plexRatingKey: item.ratingKey
              };
            }

            // Prefer Plex's GUID-derived TMDB ID over fuzzy title search.
            const itemTmdbIdNum = item.tmdbId ? parseInt(item.tmdbId, 10) : NaN;
            const trustedTmdbId = Number.isFinite(itemTmdbIdNum) && itemTmdbIdNum > 0 ? itemTmdbIdNum : null;

            if (trustedTmdbId) {
              try {
                const detailsResponse = await tmdbGet(`/movie/${trustedTmdbId}`, {
                  params: {
                    api_key: TMDB_API_KEY,
                    append_to_response: 'release_dates',
                    language: 'en-US'
                  }
                });
                const tmdbMovie = detailsResponse.data;

                let contentRating: string | undefined;
                const releaseDates = tmdbMovie.release_dates?.results || [];
                const usRelease = releaseDates.find((r: any) => r.iso_3166_1 === 'US');
                if (usRelease?.release_dates) {
                  const certifiedRelease = usRelease.release_dates.find((rd: any) => rd.certification);
                  contentRating = certifiedRelease?.certification || undefined;
                }

                return {
                  id: trustedTmdbId,
                  title: tmdbMovie.title,
                  overview: tmdbMovie.overview,
                  poster_path: posterUrl(tmdbMovie.poster_path) ?? null,
                  backdrop_path: backdropUrl(tmdbMovie.backdrop_path, 'w1280') ?? null,
                  release_date: tmdbMovie.release_date,
                  vote_average: tmdbMovie.vote_average,
                  genre_ids: (tmdbMovie.genres || []).map((g: { id: number }) => g.id),
                  popularity: tmdbMovie.popularity ?? 0,
                  imdb_id: tmdbMovie.imdb_id || undefined,
                  content_rating: contentRating,
                  isAvailableOnPlex: true,
                  isManualOverride: false,
                  runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
                  viewOffset: item.viewOffset,
                  watchDuration: item.duration,
                  lastViewedAt: item.lastViewedAt,
                  contentType: 'movie' as const,
                  plexRatingKey: item.ratingKey
                };
              } catch (error) {
                // A 404 from a *trusted* id means Plex's GUID points at a TMDB
                // entry that's been deleted or merged. Skip the title-search
                // fallback (which would re-introduce the wrong-movie bug) and
                // return a basic result with the correct id.
                if (axios.isAxiosError(error) && error.response?.status === 404) {
                  logger.warn(
                    `[Continue Watching] TMDB id ${trustedTmdbId} from Plex GUID returned 404 for "${item.title}" — entry deleted/merged, skipping title-search fallback`
                  );
                  return {
                    id: trustedTmdbId,
                    title: item.title,
                    overview: item.summary || '',
                    poster_path: null,
                    backdrop_path: null,
                    release_date: item.year ? `${item.year}-01-01` : '',
                    vote_average: 0,
                    genre_ids: [],
                    popularity: 0,
                    isAvailableOnPlex: true,
                    isManualOverride: false,
                    runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
                    viewOffset: item.viewOffset,
                    watchDuration: item.duration,
                    lastViewedAt: item.lastViewedAt,
                    contentType: 'movie' as const,
                    plexRatingKey: item.ratingKey
                  };
                }
                logger.warn(
                  `[Continue Watching] TMDB lookup by id ${trustedTmdbId} failed for "${item.title}", falling back to title search:`,
                  error
                );
              }
            }

            const searchResponse = await tmdbGet(`/search/movie`, {
              params: {
                api_key: TMDB_API_KEY,
                query: item.title,
                year: item.year,
                include_adult: !filterAdultContent,
                language: 'en-US'
              }
            });

            if (searchResponse.data.results && searchResponse.data.results.length > 0) {
              const tmdbMovie = searchResponse.data.results[0];

              // Get detailed movie info for runtime and content rating
              let imdbId;
              let contentRating;
              try {
                const detailsResponse = await tmdbGet(`/movie/${tmdbMovie.id}`, {
                  params: {
                    api_key: TMDB_API_KEY,
                    append_to_response: 'release_dates',
                    language: 'en-US'
                  }
                });
                imdbId = detailsResponse.data.imdb_id;

                // Get US content rating
                const releaseDates = detailsResponse.data.release_dates?.results || [];
                const usRelease = releaseDates.find((r: any) => r.iso_3166_1 === 'US');
                if (usRelease?.release_dates) {
                  const certifiedRelease = usRelease.release_dates.find((rd: any) => rd.certification);
                  contentRating = certifiedRelease?.certification || undefined;
                }
              } catch (detailsError) {
                logger.error(`Error fetching movie details for ${item.title}:`, detailsError);
              }

              return {
                id: tmdbMovie.id,
                title: tmdbMovie.title,
                overview: tmdbMovie.overview,
                poster_path: posterUrl(tmdbMovie.poster_path) ?? null,
                backdrop_path: backdropUrl(tmdbMovie.backdrop_path, 'w1280') ?? null,
                release_date: tmdbMovie.release_date,
                vote_average: tmdbMovie.vote_average,
                genre_ids: tmdbMovie.genre_ids || [],
                popularity: tmdbMovie.popularity,
                imdb_id: imdbId,
                content_rating: contentRating,
                isAvailableOnPlex: true,
                isManualOverride: false,
                runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
                viewOffset: item.viewOffset,
                watchDuration: item.duration,
                lastViewedAt: item.lastViewedAt,
                contentType: 'movie' as const,
                plexRatingKey: item.ratingKey
              };
            }

            // Fallback for movies not found in TMDB
            return {
              id: trustedTmdbId ?? (parseInt(item.ratingKey) || 0),
              title: item.title,
              overview: item.summary || '',
              poster_path: null,
              backdrop_path: null,
              release_date: item.year ? `${item.year}-01-01` : '',
              vote_average: 0,
              genre_ids: [],
              popularity: 0,
              isAvailableOnPlex: true,
              isManualOverride: false,
              runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
              viewOffset: item.viewOffset,
              watchDuration: item.duration,
              lastViewedAt: item.lastViewedAt,
              contentType: 'movie' as const,
              plexRatingKey: item.ratingKey
            };
          }

          // For episodes, search TMDB for the TV show to get poster and show ID
          const showTitle = item.showTitle || item.title;

          if (!TMDB_API_KEY) {
            // Return basic data if no TMDB key
            return {
              id: parseInt(item.showRatingKey || item.ratingKey) || 0,
              title: showTitle,
              name: showTitle,
              overview: item.summary || '',
              poster_path: null,
              backdrop_path: null,
              first_air_date: item.year ? `${item.year}-01-01` : '',
              release_date: item.episodeAirDate || '', // Episode air date for display
              vote_average: 0,
              genre_ids: [],
              popularity: 0,
              isAvailableOnPlex: true,
              isManualOverride: false,
              runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
              viewOffset: item.viewOffset,
              watchDuration: item.duration,
              lastViewedAt: item.lastViewedAt,
              contentType: 'episode' as const,
              plexRatingKey: item.ratingKey,
              episodeInfo: {
                seasonNumber: item.seasonNumber,
                episodeNumber: item.episodeNumber,
                episodeTitle: item.episodeTitle // Use the actual episode title from Plex
              }
            };
          }

          // Prefer the show's TMDB ID from plex_tv_shows (synced from Plex's
          // GUID) over fuzzy title search on the show name.
          const trustedShowTmdbId = item.showRatingKey
            ? showTmdbIdByRk.get(String(item.showRatingKey)) ?? null
            : null;

          if (trustedShowTmdbId) {
            try {
              const detailsResponse = await tmdbGet(`/tv/${trustedShowTmdbId}`, {
                params: {
                  api_key: TMDB_API_KEY,
                  append_to_response: 'content_ratings',
                  language: 'en-US'
                }
              });
              const tmdbShow = detailsResponse.data;

              const contentRatings = tmdbShow.content_ratings?.results || [];
              const usRating = contentRatings.find((r: any) => r.iso_3166_1 === 'US');
              const contentRating = usRating?.rating || undefined;

              return {
                id: trustedShowTmdbId,
                title: showTitle,
                name: showTitle,
                overview: tmdbShow.overview || item.summary || '',
                poster_path: posterUrl(tmdbShow.poster_path) ?? null,
                backdrop_path: backdropUrl(tmdbShow.backdrop_path, 'w1280') ?? null,
                first_air_date: tmdbShow.first_air_date || (item.year ? `${item.year}-01-01` : ''),
                release_date: item.episodeAirDate || '',
                vote_average: tmdbShow.vote_average || 0,
                genre_ids: (tmdbShow.genres || []).map((g: { id: number }) => g.id),
                popularity: tmdbShow.popularity || 0,
                content_rating: contentRating,
                isAvailableOnPlex: true,
                isManualOverride: false,
                runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
                viewOffset: item.viewOffset,
                watchDuration: item.duration,
                lastViewedAt: item.lastViewedAt,
                contentType: 'episode' as const,
                plexRatingKey: item.ratingKey,
                episodeInfo: {
                  seasonNumber: item.seasonNumber,
                  episodeNumber: item.episodeNumber,
                  episodeTitle: item.episodeTitle,
                  showId: trustedShowTmdbId
                }
              };
            } catch (error) {
              // A 404 from a *trusted* show id means the plex_tv_shows row
              // points at a TMDB entry that's been deleted or merged. Skip
              // the title-search fallback (which would re-introduce the
              // wrong-show bug) and return a basic result with the correct id.
              if (axios.isAxiosError(error) && error.response?.status === 404) {
                logger.warn(
                  `[Continue Watching] TMDB show id ${trustedShowTmdbId} from plex_tv_shows returned 404 for "${showTitle}" — entry deleted/merged, skipping title-search fallback`
                );
                return {
                  id: trustedShowTmdbId,
                  title: showTitle,
                  name: showTitle,
                  overview: item.summary || '',
                  poster_path: null,
                  backdrop_path: null,
                  first_air_date: item.year ? `${item.year}-01-01` : '',
                  release_date: item.episodeAirDate || '',
                  vote_average: 0,
                  genre_ids: [],
                  popularity: 0,
                  isAvailableOnPlex: true,
                  isManualOverride: false,
                  runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
                  viewOffset: item.viewOffset,
                  watchDuration: item.duration,
                  lastViewedAt: item.lastViewedAt,
                  contentType: 'episode' as const,
                  plexRatingKey: item.ratingKey,
                  episodeInfo: {
                    seasonNumber: item.seasonNumber,
                    episodeNumber: item.episodeNumber,
                    episodeTitle: item.episodeTitle,
                    showId: trustedShowTmdbId
                  }
                };
              }
              logger.warn(
                `[Continue Watching] TMDB lookup by show id ${trustedShowTmdbId} failed for "${showTitle}", falling back to title search:`,
                error
              );
            }
          }

          // Search TMDB for the TV show
          const tvSearchResponse = await tmdbGet(`/search/tv`, {
            params: {
              api_key: TMDB_API_KEY,
              query: showTitle,
              include_adult: !filterAdultContent,
              language: 'en-US'
            }
          });

          if (tvSearchResponse.data.results && tvSearchResponse.data.results.length > 0) {
            const tmdbShow = tvSearchResponse.data.results[0];

            // Get detailed show info for content rating
            let contentRating;
            try {
              const detailsResponse = await tmdbGet(`/tv/${tmdbShow.id}`, {
                params: {
                  api_key: TMDB_API_KEY,
                  append_to_response: 'content_ratings',
                  language: 'en-US'
                }
              });

              // Get US content rating
              const contentRatings = detailsResponse.data.content_ratings?.results || [];
              const usRating = contentRatings.find((r: any) => r.iso_3166_1 === 'US');
              contentRating = usRating?.rating || undefined;
            } catch (detailsError) {
              logger.error(`Error fetching TV show details for ${showTitle}:`, detailsError);
            }

            return {
              id: tmdbShow.id,
              title: showTitle,
              name: showTitle,
              overview: tmdbShow.overview || item.summary || '',
              poster_path: posterUrl(tmdbShow.poster_path) ?? null,
              backdrop_path: backdropUrl(tmdbShow.backdrop_path, 'w1280') ?? null,
              first_air_date: tmdbShow.first_air_date || (item.year ? `${item.year}-01-01` : ''),
              release_date: item.episodeAirDate || '', // Episode air date for display
              vote_average: tmdbShow.vote_average || 0,
              genre_ids: tmdbShow.genre_ids || [],
              popularity: tmdbShow.popularity || 0,
              content_rating: contentRating,
              isAvailableOnPlex: true,
              isManualOverride: false,
              runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
              viewOffset: item.viewOffset,
              watchDuration: item.duration,
              lastViewedAt: item.lastViewedAt,
              contentType: 'episode' as const,
              plexRatingKey: item.ratingKey,
              episodeInfo: {
                seasonNumber: item.seasonNumber,
                episodeNumber: item.episodeNumber,
                episodeTitle: item.episodeTitle, // Use the actual episode title from Plex
                showId: tmdbShow.id // TMDB show ID for navigation
              }
            };
          }

          // Fallback if TMDB search fails
          return {
            id: parseInt(item.showRatingKey || item.ratingKey) || 0,
            title: showTitle,
            name: showTitle,
            overview: item.summary || '',
            poster_path: null,
            backdrop_path: null,
            first_air_date: item.year ? `${item.year}-01-01` : '',
            release_date: item.episodeAirDate || '', // Episode air date for display
            vote_average: 0,
            genre_ids: [],
            popularity: 0,
            isAvailableOnPlex: true,
            isManualOverride: false,
            runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
            viewOffset: item.viewOffset,
            watchDuration: item.duration,
            lastViewedAt: item.lastViewedAt,
            contentType: 'episode' as const,
            plexRatingKey: item.ratingKey,
            episodeInfo: {
              seasonNumber: item.seasonNumber,
              episodeNumber: item.episodeNumber,
              episodeTitle: item.episodeTitle // Use the actual episode title from Plex
            }
          };
        } catch (error) {
          logger.error(`Error enriching continue watching item ${item.title}:`, error);
          const isEpisode = item.type === 'episode';
          const fallbackTitle = isEpisode ? (item.showTitle || item.title) : item.title;
          return {
            id: parseInt(item.ratingKey) || 0,
            title: fallbackTitle,
            overview: item.summary || '',
            poster_path: null,
            backdrop_path: null,
            release_date: isEpisode ? (item.episodeAirDate || '') : (item.year ? `${item.year}-01-01` : ''),
            vote_average: 0,
            genre_ids: [],
            popularity: 0,
            isAvailableOnPlex: true,
            isManualOverride: false,
            runtime: item.duration ? Math.round(item.duration / 60000) : undefined,
            viewOffset: item.viewOffset,
            watchDuration: item.duration,
            lastViewedAt: item.lastViewedAt,
            contentType: item.type as 'movie' | 'episode',
            plexRatingKey: item.ratingKey,
            ...(isEpisode && {
              episodeInfo: {
                seasonNumber: item.seasonNumber,
                episodeNumber: item.episodeNumber,
                episodeTitle: item.episodeTitle // Use the actual episode title from Plex
              }
            })
          };
        }
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    );

    // Filter out blocked movies (only for movie type)
    const blockedMoviesResult = await pool.query('SELECT tmdb_id FROM blocked_movies');
    const blockedIds = new Set(blockedMoviesResult.rows.map(row => row.tmdb_id));

    const filteredItems = enrichedItems.filter(item => {
      if (item.contentType === 'movie') {
        return !blockedIds.has(item.id);
      }
      return true; // Don't filter episodes
    });

    logger.info(`Continue watching: returning ${filteredItems.length} items for user ${user.username}`);
    res.json({ results: filteredItems });
  } catch (error) {
    logger.error('Error fetching continue watching items:', error);
    return res.status(500).json({ error: 'Failed to fetch continue watching items' });
  }
});
router.post('/update-plex-status', async (req, res) => {
  const { tmdbId, title, year, isAvailable, notes } = req.body;
  
  logger.info('📍 POST /api/movies/update-plex-status - Body:', req.body);
  
  if (!tmdbId || typeof isAvailable !== 'boolean') {
    return res.status(400).json({ error: 'tmdbId and isAvailable (boolean) are required' });
  }
  
  try {
    const result = await pool.query(
      `INSERT INTO plex_availability (tmdb_id, title, year, is_available, notes) 
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tmdb_id) DO UPDATE SET 
         is_available = EXCLUDED.is_available,
         title = EXCLUDED.title,
         year = EXCLUDED.year,
         updated_at = CURRENT_TIMESTAMP,
         notes = EXCLUDED.notes
       RETURNING *`,
      [tmdbId, title, year, isAvailable, notes || null]
    );
    
    logger.info(`📝 Updated Plex availability: ${title} (${tmdbId}) = ${isAvailable}`);
    
    res.json({ 
      success: true, 
      message: `Updated Plex status for "${title}"`,
      data: result.rows[0]
    });
  } catch (error) {
    logger.error('❌ Error updating Plex status:', error);
    // Safely log error details without circular references
    if (error instanceof Error) {
      logger.error('❌ Error details:', { message: error.message, stack: error.stack });
    } else {
      logger.error('❌ Error details:', String(error));
    }
    res.status(500).json({ error: 'Failed to update Plex status' });
  }
});
router.delete('/plex-override/:tmdbId', async (req, res) => {
  const { tmdbId } = req.params;
  
  if (!tmdbId) {
    return res.status(400).json({ error: 'tmdbId is required' });
  }
  
  try {
    const result = await pool.query(
      'DELETE FROM plex_availability WHERE tmdb_id = $1 RETURNING *',
      [tmdbId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'No manual override found for this movie' });
    }
    
    logger.info(`🗑️ Removed Plex override: ${result.rows[0].title} (${tmdbId})`);
    
    res.json({ 
      success: true, 
      message: `Removed manual override for "${result.rows[0].title}"`,
      data: result.rows[0]
    });
  } catch (error) {
    logger.error('Error removing Plex override:', error);
    res.status(500).json({ error: 'Failed to remove Plex override' });
  }
});
router.get('/debug-plex/:title', async (req, res) => {
  const { title } = req.params;
  const year = req.query.year ? parseInt(req.query.year as string) : undefined;
  
  try {
    const libraries = await plexLibraryService.getLibraries();
    logger.info(`📚 Found ${libraries.length} libraries:`, libraries.map((l: PlexLibrary) => l.title));
    
    if (libraries.length === 0) {
      return res.json({ error: 'No movie libraries found', libraries: [] });
    }
    
    const library = libraries[0];
    logger.info(`🎬 Testing in library: ${library.title} (key: ${library.key})`);
    
    // Test exact title first
    const exactSearch = await plexSearchService.searchMovieInLibrary(library.key, title, year);
    logger.info(`📊 Exact search "${title}":`, exactSearch.map(m => ({ title: m.title, year: m.year })));
    
    // Test Episode VIII version
    const episodeTitle = 'Star Wars: Episode VIII - The Last Jedi';
    const episodeSearch = await plexSearchService.searchMovieInLibrary(library.key, episodeTitle, year);
    logger.info(`📊 Episode search "${episodeTitle}":`, episodeSearch.map(m => ({ title: m.title, year: m.year })));
    
    // Test partial searches
    const partialSearches = ['Last Jedi', 'Star Wars Last', 'Episode VIII'];
    const partialResults: Record<string, {title: string; year: number}[]> = {};
    
    for (const partial of partialSearches) {
      const result = await plexSearchService.searchMovieInLibrary(library.key, partial);
      partialResults[partial] = result.map(m => ({ title: m.title, year: m.year }));
      logger.info(`📊 Partial search "${partial}":`, partialResults[partial]);
    }
    
    const isAvailable = await plexSearchService.isMovieAvailable(title, year);
    logger.info(`✅ Final isMovieAvailable result: ${isAvailable}`);
    
    res.json({
      title,
      year,
      isAvailable,
      libraries: libraries.map((l: PlexLibrary) => ({ title: l.title, key: l.key })),
      exactSearch: exactSearch.map(m => ({ title: m.title, year: m.year })),
      episodeSearch: episodeSearch.map(m => ({ title: m.title, year: m.year })),
      partialResults
    });
    
  } catch (error) {
    // Log full error server-side for debugging, send generic message to client
    logger.error('Debug endpoint error:', error);
    res.status(500).json({ error: 'Debug operation failed' });
  }
});

export default router;
