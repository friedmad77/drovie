import { Router } from 'express';
import { traktGet } from '../../../shared/trakt/traktClient';
import { Movie, TraktMovie } from '../../../shared/types/index';
import plexSearchService from '../../plex/services/plexSearchService';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import settingsService from '../../admin/services/settingsService';
import { extractYearFromRequest } from '../../../shared/utils/dateUtils';
import { createServiceLogger } from '../../../utils/logger';
import { handleExternalAPIError } from '../../../shared/utils/apiErrorHandler';
import { filterBlockedMovies } from '../../../shared/utils/blockedContentFilter';
import { filterByNotability, passesLanguageNotability } from '../../../shared/utils/notabilityFilter';
import { fetchTmdbListWithBackfill } from '../../../shared/utils/tmdbListBackfill';
import { refreshPlexAvailabilityBatch, refreshPlexAvailabilityWithFallback } from '../../../shared/utils/plexAvailabilityRefresh';
import { TMDBSearchResponse } from '../types/tmdb';
import movieCacheService from '../services/movieCacheService';
import rottenTomatoesService from '../services/rottenTomatoesService';
import { posterUrl, backdropUrl } from '../../../shared/tmdb/imageUrls';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { fetchMovieWithContentRating } from '../../../shared/tmdb/movieDetails';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import movieEnrichmentService from '../services/movieEnrichmentService';
import { getCollectionParts, mergeCollectionFirst } from '../services/movieCollectionService';
import { getUniverseShelf } from '../services/movieUniverseService';

const router = Router();
const logger = createServiceLogger('Movies-Discovery');


/**
 * Per-shelf enrichment concurrency.
 *
 * Secondary to the global cap inside `tmdbGet` — this keeps a single shelf
 * from queueing its whole page inside the client and starving other
 * endpoints rendering on the same page load.
 */
const TMDB_ENRICH_CONCURRENCY = 5;
const apiCacheService = movieCacheService.apiCacheService;

interface PlexStatus {
  isAvailable: boolean;
  isManualOverride: boolean;
  ratingKey?: string;
}

/** Batch-fetch Plex availability and rating keys for multiple TMDB IDs (2 queries total). */
async function batchCheckPlexStatus(tmdbIds: number[]): Promise<Map<number, PlexStatus>> {
  const [overridesResult, ratingKeysResult] = await Promise.all([
    pool.query('SELECT tmdb_id, is_available FROM plex_availability WHERE tmdb_id = ANY($1)', [tmdbIds]),
    pool.query('SELECT tmdb_id, plex_rating_key FROM plex_movies WHERE tmdb_id = ANY($1) AND is_active = true', [tmdbIds])
  ]);

  const overridesMap = new Map<number, boolean>();
  for (const row of overridesResult.rows) {
    overridesMap.set(row.tmdb_id, row.is_available);
  }
  const ratingKeyMap = new Map<number, string>();
  for (const row of ratingKeysResult.rows) {
    ratingKeyMap.set(row.tmdb_id, row.plex_rating_key);
  }

  const result = new Map<number, PlexStatus>();
  for (const id of tmdbIds) {
    const ratingKey = ratingKeyMap.get(id);
    if (overridesMap.has(id)) {
      result.set(id, { isAvailable: overridesMap.get(id)!, isManualOverride: true, ratingKey });
    } else {
      result.set(id, { isAvailable: false, isManualOverride: false, ratingKey });
    }
  }
  return result;
}

/**
 * Put the movie's own franchise entries (its TMDB collection) at the front of a
 * Related Movies shelf. Trakt and TMDB `/similar` don't reliably return
 * sequels or prequels; see movieCollectionService.
 *
 * `refreshPlex: false` is for callers that refresh Plex availability on the
 * merged list themselves (the cache-hit paths), so parts aren't checked twice.
 */
async function withCollectionFirst(
  id: string,
  related: Movie[],
  apiKey: string,
  { refreshPlex }: { refreshPlex: boolean },
): Promise<Movie[]> {
  const movieId = Number(id);
  const parts = await getCollectionParts(movieId, apiKey);
  if (parts.length === 0) return related;
  const partsReady = refreshPlex ? await refreshPlexAvailabilityWithFallback(parts) : parts;
  return mergeCollectionFirst(partsReady, related, movieId);
}

/** Single-movie Plex status check with PlexService API fallback (for movies not in plex_availability). */
async function getPlexStatus(statusMap: Map<number, PlexStatus>, tmdbId: number, title: string, releaseYear?: number | string): Promise<PlexStatus> {
  const cached = statusMap.get(tmdbId);
  if (!cached) return { isAvailable: false, isManualOverride: false };
  if (cached.isManualOverride) return cached;
  // Not in plex_availability — try live Plex search
  try {
    const isAvailable = await plexSearchService.isMovieAvailable(title, releaseYear, tmdbId);
    return { ...cached, isAvailable };
  } catch {
    return cached;
  }
}


router.get('/discover', async (req, res) => {
  const { 
    page,
    sort_by = 'popularity.desc',
    with_genres,
    primary_release_year,
    'primary_release_date.gte': release_date_gte,
    'primary_release_date.lte': release_date_lte,
    'vote_average.gte': vote_average_gte,
    'vote_average.lte': vote_average_lte,
    'with_runtime.gte': runtime_gte,
    'with_runtime.lte': runtime_lte,
    with_companies,
    with_crew,
    with_cast,
    with_people,
    certification_country = 'US',
    certification,
    'certification.lte': certification_lte,
    region = 'US',
    language = 'en-US',
    // Opt-in for callers that specifically want unreleased/unrated titles —
    // e.g. the for-you "Coming soon for you" shelf. Upcoming movies have
    // vote_average=0, so the default-on vote_average>0 filter would strip
    // almost the entire 90-day forward window.
    include_unrated
  } = req.query;

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({ 
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Get adult content filtering setting
    const filterAdultContent = await settingsService.shouldFilterAdultContent();
    // Notability gate threshold — applied post-fetch (below) since the gate
    // ("English OR foreign-with-enough-votes") isn't expressible as a TMDB
    // discover param. Keeps discover-driven shelves (browse + For You
    // genre/coming-soon) consistent with the dedicated discovery shelves.
    const minForeignVoteCount = await configHelper.getMinForeignVoteCount();

    // Build discover parameters
    const discoverParams: Record<string, string | number | boolean> = {
      api_key: TMDB_API_KEY,
      language: language as string,
      sort_by: sort_by as string,
      include_adult: !filterAdultContent,
      page: (page as string) || 1,
      region: region as string
    };

    // Add filters if provided
    if (with_genres) discoverParams.with_genres = with_genres as string;
    if (primary_release_year) discoverParams.primary_release_year = primary_release_year as string;
    if (release_date_gte) discoverParams['primary_release_date.gte'] = release_date_gte as string;
    if (release_date_lte) discoverParams['primary_release_date.lte'] = release_date_lte as string;
    if (vote_average_gte) discoverParams['vote_average.gte'] = vote_average_gte as string;
    if (vote_average_lte) discoverParams['vote_average.lte'] = vote_average_lte as string;
    if (runtime_gte) discoverParams['with_runtime.gte'] = runtime_gte as string;
    if (runtime_lte) discoverParams['with_runtime.lte'] = runtime_lte as string;
    if (with_companies) discoverParams.with_companies = with_companies as string;
    if (with_crew) discoverParams.with_crew = with_crew as string;
    if (with_cast) discoverParams.with_cast = with_cast as string;
    if (with_people) discoverParams.with_people = with_people as string;
    if (certification_country) discoverParams.certification_country = certification_country as string;
    if (certification) discoverParams.certification = certification as string;
    if (certification_lte) discoverParams['certification.lte'] = certification_lte as string;

    const response = await tmdbGet(`/discover/movie`, {
      params: discoverParams
    });

    // Filter out movies without release dates, and (unless the caller asked
    // for unrated titles) with zero TMDB scores. Also apply the notability gate
    // here at the raw stage — both fields are present and dropping items before
    // enrichment keeps the per-item cost flat and the pagination estimate honest.
    const allowUnrated = include_unrated === 'true' || include_unrated === '1';
    const filteredMovies = response.data.results.filter((movie: { release_date: string; vote_average: number; original_language?: string; vote_count?: number }) =>
      movie.release_date
        && movie.release_date.trim() !== ''
        && (allowUnrated || movie.vote_average > 0)
        && passesLanguageNotability(movie, minForeignVoteCount)
    );

    const plexStatusMap = await batchCheckPlexStatus(filteredMovies.map((m: { id: number }) => m.id));

    const movies: Movie[] = (await processWithConcurrencyLimit(
      filteredMovies,
      async (movie: { id: number; title: string; overview: string; poster_path: string | null; release_date: string; vote_average: number; vote_count?: number; genre_ids: number[]; popularity: number; original_language?: string }) => {
        const releaseYear = extractYearFromRequest(movie);

        // Check Plex availability and rating key
        const { isAvailable, isManualOverride, ratingKey } = await getPlexStatus(plexStatusMap, movie.id, movie.title, releaseYear);
        
        // Update any downloading requests if movie is now available
        if (!isManualOverride && releaseYear !== undefined) {
          await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear.toString(), isAvailable);
        }
        
        // Fetch IMDB ID, Rotten Tomatoes ratings, and content rating for discover results
        let imdbId: string | undefined;
        let rottenTomatoesRatings: { critics_score?: number; audience_score?: number } | undefined;
        let contentRating: string | undefined;
        
        try {
          const detail = await fetchMovieWithContentRating(movie.id, TMDB_API_KEY);

          imdbId = detail.imdbId;
          contentRating = detail.contentRating;
          if (imdbId) {
            rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
          }
        } catch (error) {
          // If we can't get movie details, just continue without additional data
          logger.error(`Failed to fetch details for movie ${movie.id}:`, error);
        }
        
        return {
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          poster_path: posterUrl(movie.poster_path) ?? null,
          release_date: movie.release_date,
          vote_average: movie.vote_average,
          genre_ids: movie.genre_ids || [],
          imdb_id: imdbId,
          rotten_tomatoes: rottenTomatoesRatings,
          content_rating: contentRating,
          popularity: movie.popularity,
          original_language: movie.original_language,
          vote_count: movie.vote_count,
          isAvailableOnPlex: isAvailable,
          isManualOverride: isManualOverride,
          ...(ratingKey && { ratingKey })
        };
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    )).filter((m) => m !== null) as Movie[];

    // Calculate more accurate pagination based on filtering
    const originalResultsCount = response.data.results.length;
    const filteredResultsCount = movies.length;
    const currentPage = response.data.page;
    const originalTotalPages = response.data.total_pages;
    const originalTotalResults = response.data.total_results;
    
    // If we have fewer results than original, estimate the filtering ratio
    let estimatedTotalResults = originalTotalResults;
    let estimatedTotalPages = originalTotalPages;
    
    if (originalResultsCount > 0) {
      const filteringRatio = filteredResultsCount / originalResultsCount;
      estimatedTotalResults = Math.ceil(originalTotalResults * filteringRatio);
      estimatedTotalPages = Math.ceil(estimatedTotalResults / 20);
      
      logger.info(`🔢 Discover pagination: page ${currentPage}, filtered ${filteredResultsCount}/${originalResultsCount} results (ratio: ${filteringRatio.toFixed(2)}), estimated total: ${estimatedTotalResults}`);
    }

    res.json({ 
      results: movies,
      page: currentPage,
      total_pages: estimatedTotalPages,
      total_results: estimatedTotalResults,
      // Include debug info for frontend
      debug: {
        original_total_results: originalTotalResults,
        original_total_pages: originalTotalPages,
        current_page_filtered: filteredResultsCount,
        current_page_original: originalResultsCount
      }
    });
  } catch (error) {
    logger.error('Error discovering movies:', error);
    return res.status(500).json({ error: 'Failed to discover movies' });
  }
});
router.get('/now-playing', async (req, res) => {
  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  // Check if refresh is requested (bypasses cache)
  const forceRefresh = req.query.refresh === 'true';

  try {
    // Check cache for enriched results first (fast path) - skip if refresh requested
    if (!forceRefresh) {
      const cachedData = await apiCacheService.getCachedResponse('in_theaters_enriched') as Movie[] | null;
      if (cachedData && Array.isArray(cachedData) && cachedData.length > 0) {
        logger.debug('📦 Cache HIT for enriched in-theaters movies');

        // Refresh Plex availability (fast DB lookups), then filter blocked +
        // foreign-language titles dynamically so setting changes apply on hit.
        const withFreshPlex = await refreshPlexAvailabilityBatch(cachedData);
        const notBlocked = await filterBlockedMovies(withFreshPlex, 'now playing');
        const filteredMovies = await filterByNotability(notBlocked, 'movie', 'in-theaters');

        logger.info(`📦 Serving ${filteredMovies.length} cached in-theaters movies`);
        return res.json({ results: filteredMovies, cached: true });
      }
    } else {
      logger.info('🔄 Force refresh requested for in-theaters movies');
    }

    logger.debug('📦 Cache MISS for enriched in-theaters movies, fetching...');

    // Cache miss - fetch and enrich movies. now_playing has no source-side
    // filter, so page through and apply the notability gate BEFORE slicing to
    // keep the shelf full without enriching extra items.
    const minForeignVoteCount = await configHelper.getMinForeignVoteCount();
    const nowPlayingResults = await fetchTmdbListWithBackfill<Movie>(
      '/movie/now_playing',
      { api_key: TMDB_API_KEY, language: 'en-US' },
      { target: 20, maxPages: 3, passes: (m) => passesLanguageNotability(m, minForeignVoteCount) }
    );
    const nowPlayingFiltered = await filterByNotability(nowPlayingResults, 'movie', 'in-theaters');
    const nowPlayingSlice = nowPlayingFiltered.slice(0, 20);
    const plexStatusMap = await batchCheckPlexStatus(nowPlayingSlice.map((m: Movie) => m.id));

    const movies: Movie[] = (await processWithConcurrencyLimit(
      nowPlayingSlice,
      async (movie: Movie) => {
        const releaseYear = extractYearFromRequest(movie);

        // Check Plex availability and rating key
        const { isAvailable, isManualOverride, ratingKey } = await getPlexStatus(plexStatusMap, movie.id, movie.title, releaseYear);

        // Update any downloading requests if movie is now available
        if (!isManualOverride && releaseYear !== undefined) {
          await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear.toString(), isAvailable);
        }

        // Fetch IMDB ID, content rating, and Rotten Tomatoes for now playing movies
        let imdbId: string | undefined;
        let contentRating: string | undefined;
        let rottenTomatoesRatings: { critics_score?: number; audience_score?: number } | undefined;

        try {
          const detail = await fetchMovieWithContentRating(movie.id, TMDB_API_KEY);

          imdbId = detail.imdbId;
          contentRating = detail.contentRating;
          if (imdbId) {
            rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
          }
        } catch (error) {
          logger.error(`Failed to fetch details for now playing movie ${movie.id}:`, error);
        }

        return {
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          poster_path: posterUrl(movie.poster_path) ?? null,
          backdrop_path: backdropUrl(movie.backdrop_path, 'w1280') ?? null,
          release_date: movie.release_date,
          vote_average: movie.vote_average,
          genre_ids: movie.genre_ids || [],
          popularity: movie.popularity,
          // Cached so the dynamic notability filter works on cache hits.
          original_language: movie.original_language,
          vote_count: movie.vote_count,
          imdb_id: imdbId,
          rotten_tomatoes: rottenTomatoesRatings,
          content_rating: contentRating,
          isAvailableOnPlex: isAvailable,
          isManualOverride: isManualOverride,
          ...(ratingKey && { ratingKey })
        };
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    )).filter((m) => m !== null) as Movie[];

    // Cache the full enriched results (before dynamic blocked/foreign filtering)
    if (movies.length > 0) {
      await apiCacheService.setCachedResponse('in_theaters_enriched', movies);
      logger.debug(`📦 Cached ${movies.length} enriched in-theaters movies`);
    }

    // Filter blocked + foreign-language titles dynamically (not cached)
    const notBlocked = await filterBlockedMovies(movies);
    const filteredMovies = await filterByNotability(notBlocked, 'movie', 'in-theaters');

    logger.info(`🎬 Successfully fetched ${filteredMovies.length} in-theaters movies`);
    res.json({ results: filteredMovies });
  } catch (error) {
    logger.error('Error fetching now playing movies:', error);
    return res.status(500).json({ error: 'Failed to fetch now playing movies' });
  }
});
router.get('/streaming', async (req, res) => {
  const forceRefresh = req.query.refresh === 'true';

  try {
    if (!forceRefresh) {
      const cachedData = await apiCacheService.getCachedResponse('streaming_movies_enriched') as Movie[] | null;
      if (cachedData && Array.isArray(cachedData) && cachedData.length > 0) {
        logger.info('📦 Serving cached streaming movies (enriched) - refreshing Plex availability');
        const withFreshPlex = await refreshPlexAvailabilityWithFallback(cachedData);
        const notBlocked = await filterBlockedMovies(withFreshPlex, 'streaming');
        const filteredMovies = await filterByNotability(notBlocked, 'movie', 'streaming');
        return res.json(filteredMovies);
      }
    } else {
      logger.info('🔄 Force refresh requested for streaming movies');
    }

    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    if (!TMDB_API_KEY) {
      logger.info('⚠️ TMDB API not configured, returning empty streaming movies list');
      return res.json([]);
    }

    logger.info('🎬 Fetching streaming movies from TMDB discover API (flatrate)');

    const filterAdultContent = await settingsService.shouldFilterAdultContent();
    const minForeignVoteCount = await configHelper.getMinForeignVoteCount();

    const discoverResponse = await tmdbGet(`/discover/movie`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US',
        sort_by: 'popularity.desc',
        include_adult: !filterAdultContent,
        'vote_count.gte': 50,
        with_watch_monetization_types: 'flatrate',
        watch_region: 'US',
        page: 1
      },
      timeout: 10000
    });

    // Apply the notability gate at the raw stage (before slicing/enriching) so
    // we don't waste enrichment on titles that would be filtered out anyway.
    const tmdbResults = (discoverResponse.data.results || [])
      .filter((movie: { release_date: string; vote_average: number; original_language?: string; vote_count?: number }) =>
        movie.release_date && movie.release_date.trim() !== '' && movie.vote_average > 0
        && passesLanguageNotability(movie, minForeignVoteCount)
      )
      .slice(0, 20);

    logger.info(`🎬 TMDB discover returned ${tmdbResults.length} streaming movies`);

    const plexStatusMap = await batchCheckPlexStatus(tmdbResults.map((m: { id: number }) => m.id));

    const movies: Movie[] = (await processWithConcurrencyLimit(
      tmdbResults,
      async (movie: { id: number; title: string; overview: string; poster_path: string | null; backdrop_path: string | null; release_date: string; vote_average: number; vote_count: number; genre_ids: number[]; popularity: number; adult: boolean; original_language: string; original_title: string; video: boolean }) => {
        const releaseYear = extractYearFromRequest(movie);

        const { isAvailable, isManualOverride, ratingKey } = await getPlexStatus(plexStatusMap, movie.id, movie.title, releaseYear);

        if (!isManualOverride && releaseYear !== undefined) {
          await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear.toString(), isAvailable);
        }

        let imdbId: string | undefined;
        let contentRating: string | undefined;
        let rottenTomatoesRatings: { critics_score?: number; audience_score?: number } | undefined;

        try {
          const detail = await fetchMovieWithContentRating(movie.id, TMDB_API_KEY);

          imdbId = detail.imdbId;
          contentRating = detail.contentRating;
          if (imdbId) {
            rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
          }
        } catch (error) {
          logger.error(`Failed to fetch details for streaming movie ${movie.id}:`, error);
        }

        return {
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          poster_path: posterUrl(movie.poster_path) ?? null,
          backdrop_path: backdropUrl(movie.backdrop_path, 'w1280') ?? null,
          release_date: movie.release_date,
          vote_average: movie.vote_average,
          genre_ids: movie.genre_ids || [],
          popularity: movie.popularity,
          // Cached so the dynamic notability filter works on cache hits.
          original_language: movie.original_language,
          vote_count: movie.vote_count,
          imdb_id: imdbId,
          rotten_tomatoes: rottenTomatoesRatings,
          content_rating: contentRating,
          isAvailableOnPlex: isAvailable,
          isManualOverride: isManualOverride,
          ...(ratingKey && { ratingKey })
        };
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    )).filter((m) => m !== null) as Movie[];

    if (movies.length > 0) {
      await apiCacheService.setCachedResponse('streaming_movies_enriched', movies);
      logger.debug(`📦 Cached ${movies.length} enriched streaming movies`);
    }

    const notBlocked = await filterBlockedMovies(movies);
    const filteredMovies = await filterByNotability(notBlocked, 'movie', 'streaming');

    logger.info(`🎬 Successfully fetched ${filteredMovies.length} streaming movies`);
    res.json(filteredMovies);
  } catch (error) {
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});
router.get('/trending/week', async (req, res) => {
  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  // Check if refresh is requested (bypasses cache)
  const forceRefresh = req.query.refresh === 'true';

  try {
    // Check cache for enriched results first (fast path) - skip if refresh requested
    if (!forceRefresh) {
      const cachedData = await apiCacheService.getCachedResponse('trending_enriched') as Movie[] | null;
      if (cachedData && Array.isArray(cachedData) && cachedData.length > 0) {
        logger.debug('📦 Cache HIT for enriched trending movies');

        // Refresh Plex availability (fast DB lookups), then filter blocked +
        // foreign-language titles dynamically so setting changes apply on hit.
        const withFreshPlex = await refreshPlexAvailabilityBatch(cachedData);
        const notBlocked = await filterBlockedMovies(withFreshPlex, 'trending');
        const filteredMovies = await filterByNotability(notBlocked, 'movie', 'trending');

        logger.info(`📦 Serving ${filteredMovies.length} cached trending movies`);
        return res.json({ results: filteredMovies, cached: true });
      }
    } else {
      logger.info('🔄 Force refresh requested for trending movies');
    }

    logger.debug('📦 Cache MISS for enriched trending movies, fetching...');

    // Cache miss - fetch and enrich movies. trending has no source-side
    // filter, so page through and apply the notability gate BEFORE slicing to
    // keep the shelf full without enriching extra items.
    const minForeignVoteCount = await configHelper.getMinForeignVoteCount();
    const trendingResults = await fetchTmdbListWithBackfill<Movie>(
      '/trending/movie/week',
      { api_key: TMDB_API_KEY, language: 'en-US' },
      { target: 20, maxPages: 3, passes: (m) => passesLanguageNotability(m, minForeignVoteCount) }
    );
    const trendingFiltered = await filterByNotability(trendingResults, 'movie', 'trending');
    const trendingSlice = trendingFiltered.slice(0, 20);
    const plexStatusMap = await batchCheckPlexStatus(trendingSlice.map((m: Movie) => m.id));

    const movies: Movie[] = (await processWithConcurrencyLimit(
      trendingSlice,
      async (movie: Movie) => {
        const releaseYear = extractYearFromRequest(movie);

        // Check Plex availability and rating key
        const { isAvailable, isManualOverride, ratingKey } = await getPlexStatus(plexStatusMap, movie.id, movie.title, releaseYear);

        // Update any downloading requests if movie is now available
        if (!isManualOverride && releaseYear !== undefined) {
          await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear.toString(), isAvailable);
        }

        // Fetch IMDB ID, content rating, and Rotten Tomatoes for trending movies
        let imdbId: string | undefined;
        let contentRating: string | undefined;
        let rottenTomatoesRatings: { critics_score?: number; audience_score?: number } | undefined;

        try {
          const detail = await fetchMovieWithContentRating(movie.id, TMDB_API_KEY);

          imdbId = detail.imdbId;
          contentRating = detail.contentRating;
          if (imdbId) {
            rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
          }
        } catch (error) {
          logger.error(`Failed to fetch details for trending movie ${movie.id}:`, error);
        }

        return {
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          poster_path: posterUrl(movie.poster_path) ?? null,
          backdrop_path: backdropUrl(movie.backdrop_path, 'w1280') ?? null,
          release_date: movie.release_date,
          vote_average: movie.vote_average,
          genre_ids: movie.genre_ids || [],
          popularity: movie.popularity,
          // Cached so the dynamic notability filter works on cache hits.
          original_language: movie.original_language,
          vote_count: movie.vote_count,
          imdb_id: imdbId,
          rotten_tomatoes: rottenTomatoesRatings,
          content_rating: contentRating,
          isAvailableOnPlex: isAvailable,
          isManualOverride: isManualOverride,
          ...(ratingKey && { ratingKey })
        };
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    )).filter((m) => m !== null) as Movie[];

    // Cache the full enriched results (before dynamic blocked/foreign filtering)
    if (movies.length > 0) {
      await apiCacheService.setCachedResponse('trending_enriched', movies);
      logger.debug(`📦 Cached ${movies.length} enriched trending movies`);
    }

    // Filter blocked + foreign-language titles dynamically (not cached)
    const notBlocked = await filterBlockedMovies(movies);
    const filteredMovies = await filterByNotability(notBlocked, 'movie', 'trending');

    logger.info(`🎬 Successfully fetched ${filteredMovies.length} trending movies`);
    res.json({ results: filteredMovies });
  } catch (error) {
    logger.error('Error fetching trending movies:', error);
    return res.status(500).json({ error: 'Failed to fetch trending movies' });
  }
});
router.get('/:id/similar', async (req, res) => {
  const { id } = req.params;
  const TMDB_API_KEY = await configHelper.getTmdbApiKey();

  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    // Check for cached enriched data first (fast path) - use different cache key for TMDB similar
    const similarCacheKey = `similar_${id}`;
    const cachedEnriched = await apiCacheService.getCachedResponse('related_movies_enriched', similarCacheKey) as Movie[] | null;

    if (cachedEnriched && cachedEnriched.length > 0) {
      logger.debug(`📦 Cache HIT for enriched similar movies for movie ${id}`);

      // Franchise entries first, then refresh Plex availability (fast DB lookups)
      // over the whole shelf, then filter blocked + low-notability
      const merged = await withCollectionFirst(id, cachedEnriched, TMDB_API_KEY, { refreshPlex: false });
      const withFreshPlex = await refreshPlexAvailabilityWithFallback(merged);
      const notBlocked = await filterBlockedMovies(withFreshPlex, 'similar');
      const validMovies = await filterByNotability(notBlocked, 'movie', 'similar');

      logger.info(`✅ Returning ${validMovies.length} cached similar movies for ${id}`);

      return res.json({
        results: validMovies,
        cached: true
      });
    }

    logger.debug(`📦 Cache MISS for enriched similar movies for movie ${id}, fetching...`);

    // Check cache for raw TMDB similar data
    let similarData = await apiCacheService.getCachedResponse('related_movies', id) as TMDBSearchResponse | null;

    if (!similarData) {
      const response = await tmdbGet(`/movie/${id}/similar`, {
        params: {
          api_key: TMDB_API_KEY,
          language: 'en-US',
          page: 1
        },
        timeout: 10000
      });
      similarData = response.data as TMDBSearchResponse;

      // Cache the similar movies data in database
      await apiCacheService.setCachedResponse('related_movies', similarData, id);
    }

    // TMDB occasionally returns a payload without a `results` array for
    // upcoming/obscure titles (or an error envelope). Treat as an empty
    // shelf rather than crashing — this endpoint is called by the for-you
    // aggregator and a 500 here silently kills becauseYouWatched.
    const minForeignVoteCount = await configHelper.getMinForeignVoteCount();
    const rawResults = (Array.isArray(similarData?.results) ? similarData.results : [])
      .filter((m: { original_language?: string; vote_count?: number }) => passesLanguageNotability(m, minForeignVoteCount));
    if (rawResults.length === 0) {
      // An unreleased sequel often has no /similar results at all, but its
      // franchise entries still belong on the shelf.
      const partsOnly = await withCollectionFirst(id, [], TMDB_API_KEY, { refreshPlex: true });
      const partsNotBlocked = await filterBlockedMovies(partsOnly, 'similar');
      const partsValid = await filterByNotability(partsNotBlocked, 'movie', 'similar');
      return res.json({ results: partsValid, cached: false });
    }

    // Full enrichment of similar movies
    const similarSlice = rawResults.slice(0, 12);
    const plexStatusMap = await batchCheckPlexStatus(similarSlice.map((m: Movie) => m.id));

    const movies: Movie[] = (await processWithConcurrencyLimit(
      similarSlice,
      async (movie: Movie) => {
        const releaseYear = extractYearFromRequest(movie);

        // Check Plex availability and rating key
        const { isAvailable, isManualOverride, ratingKey } = await getPlexStatus(plexStatusMap, movie.id, movie.title, releaseYear);

        // Update any downloading requests if movie is now available
        if (!isManualOverride && releaseYear !== undefined) {
          await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear.toString(), isAvailable);
        }

        // Fetch IMDB ID, content rating, and Rotten Tomatoes for similar movies
        let imdbId: string | undefined;
        let contentRating: string | undefined;
        let rottenTomatoesRatings: { critics_score?: number; audience_score?: number } | undefined;

        try {
          // Details and release dates in a single request.
          const detailsResponse = await tmdbGet<{
            imdb_id?: string;
            release_dates?: { results: { iso_3166_1: string; release_dates: { certification?: string }[] }[] };
          }>(`/movie/${movie.id}`, {
            params: { api_key: TMDB_API_KEY, append_to_response: 'release_dates' }
          });
          imdbId = detailsResponse.data.imdb_id;

          const usReleases = detailsResponse.data.release_dates?.results.find((country: { iso_3166_1: string; release_dates: { certification?: string }[] }) => country.iso_3166_1 === 'US');
          if (usReleases && usReleases.release_dates.length > 0) {
            contentRating = usReleases.release_dates[0].certification || undefined;
          }

          // Get Rotten Tomatoes ratings from cache only (non-blocking for similar movies)
          if (imdbId) {
            rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
          }
        } catch (detailsError) {
          logger.warn(`Could not fetch additional details for similar movie ${movie.id}:`, detailsError);
        }

        return {
          id: movie.id,
          title: movie.title,
          overview: movie.overview,
          poster_path: movie.poster_path,
          release_date: movie.release_date,
          vote_average: movie.vote_average,
          genre_ids: movie.genre_ids || [],
          popularity: movie.popularity,
          // Carried through so the For You aggregator + this endpoint's notability
          // filter can gate "Because you watched" rows.
          original_language: movie.original_language,
          vote_count: movie.vote_count,
          imdb_id: imdbId,
          rotten_tomatoes: rottenTomatoesRatings,
          content_rating: contentRating,
          isAvailableOnPlex: isAvailable,
          isManualOverride: isManualOverride,
          ...(ratingKey && { ratingKey })
        };
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    )).filter((m) => m !== null) as Movie[];

    // Cache the enriched results
    if (movies.length > 0) {
      await apiCacheService.setCachedResponse('related_movies_enriched', movies, similarCacheKey);
      logger.debug(`📦 Cached ${movies.length} enriched similar movies for movie ${id}`);
    }

    // Franchise entries first, then filter out blocked + low-notability movies
    const merged = await withCollectionFirst(id, movies, TMDB_API_KEY, { refreshPlex: true });
    const notBlocked = await filterBlockedMovies(merged);
    const filteredMovies = await filterByNotability(notBlocked, 'movie', 'similar');

    res.json({ results: filteredMovies });
  } catch (error) {
    logger.error('Error fetching similar movies:', error);
    if (error instanceof Error) {
      return handleExternalAPIError(error, res, 'TMDB', logger);
    }
    return res.status(500).json({ error: 'Failed to fetch similar movies' });
  }
});
/**
 * The movie's universe ("Marvel Cinematic Universe") or studio ("More from
 * Pixar") shelf, or `{ shelf: null }` when it matches neither. See
 * movieUniverseService for the hand-picked lists and why they exist.
 *
 * Plex availability comes from the synced library table plus manual
 * overrides only, with no live Plex search: a universe shelf can hold 40+
 * films. Deliberately not deduped against Related Movies.
 */
router.get('/:id/universe', async (req, res) => {
  const movieId = Number(req.params.id);
  if (!Number.isInteger(movieId) || movieId <= 0) {
    return res.status(400).json({ error: 'Invalid movie id' });
  }

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    const shelf = await getUniverseShelf(movieId, TMDB_API_KEY);
    if (!shelf) return res.json({ shelf: null });

    const others = shelf.movies.filter(m => m.id !== movieId);
    const plexStatus = others.length > 0
      ? await batchCheckPlexStatus(others.map(m => m.id))
      : new Map<number, PlexStatus>();
    const withPlex = others.map(m => {
      const status = plexStatus.get(m.id);
      return {
        ...m,
        // A manual override wins; otherwise "in the synced Plex library".
        isAvailableOnPlex: status?.isManualOverride ? status.isAvailable : !!status?.ratingKey,
        isManualOverride: status?.isManualOverride ?? false,
        ...(status?.ratingKey && { ratingKey: status.ratingKey })
      };
    });
    const notBlocked = await filterBlockedMovies(withPlex, 'universe');
    const results = await filterByNotability(notBlocked, 'movie', 'universe');

    if (results.length === 0) return res.json({ shelf: null });
    return res.json({ shelf: { kind: shelf.kind, title: shelf.title, results } });
  } catch (error) {
    // Optional shelf: degrade to "no shelf" rather than an error on the page.
    logger.warn(`Error building universe shelf for movie ${movieId}:`, error);
    return res.json({ shelf: null });
  }
});

router.get('/:id/recommendations', async (req, res) => {
  const { id } = req.params;
  const TRAKT_CLIENT_ID = await configHelper.getTraktClientId();
  const TMDB_API_KEY = await configHelper.getTmdbApiKey();

  if (!TRAKT_CLIENT_ID) {
    // Fallback to TMDB similar movies if Trakt not configured
    logger.info('🔄 Trakt not configured, falling back to TMDB similar movies');
    return res.redirect(`/api/movies/${id}/similar`);
  }

  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured (required for movie data)'
    });
  }

  try {
    // Check for cached enriched data first (fast path)
    const cachedEnriched = await apiCacheService.getCachedResponse('related_movies_enriched', id) as Movie[] | null;

    if (cachedEnriched && cachedEnriched.length > 0) {
      logger.debug(`📦 Cache HIT for enriched recommendations for movie ${id}`);

      // Franchise entries first, then refresh Plex availability (fast DB lookups)
      // over the whole shelf, then filter blocked + low-notability
      const merged = await withCollectionFirst(id, cachedEnriched, TMDB_API_KEY, { refreshPlex: false });
      const withFreshPlex = await refreshPlexAvailabilityWithFallback(merged);
      const notBlocked = await filterBlockedMovies(withFreshPlex, 'recommendations');
      const validMovies = await filterByNotability(notBlocked, 'movie', 'recommendations');

      logger.info(`✅ Returning ${validMovies.length} cached Trakt recommendations for ${id}`);

      return res.json({
        results: validMovies,
        source: 'trakt',
        total_results: validMovies.length,
        cached: true
      });
    }

    logger.debug(`📦 Cache MISS for enriched recommendations for movie ${id}, fetching...`);

    // First, get TMDB movie details to get IMDB ID for Trakt
    const tmdbResponse = await tmdbGet(`/movie/${id}`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US'
      },
      timeout: 10000
    });

    const tmdbMovie = tmdbResponse.data;
    const imdbId = tmdbMovie.imdb_id;

    if (!imdbId) {
      logger.info(`⚠️ No IMDB ID found for TMDB movie ${id}, falling back to TMDB similar`);
      return res.redirect(`/api/movies/${id}/similar`);
    }

    // Check cache for raw Trakt data
    let traktData = await apiCacheService.getCachedResponse('related_movies', id) as TraktMovie[] | null;

    if (!traktData) {
      logger.info(`🎬 Trakt API call for recommendations based on ${imdbId}`);

      // Get related movies from Trakt.tv
      const traktResponse = await traktGet(`/movies/${imdbId}/related`, {
        clientId: TRAKT_CLIENT_ID,
        timeout: 10000
      });

      traktData = traktResponse.data;

      // Cache the Trakt recommendations in database
      await apiCacheService.setCachedResponse('related_movies', traktData, id);
    }

    // Ensure we have data from Trakt
    if (!traktData || traktData.length === 0) {
      logger.info(`⚠️ No Trakt recommendations found for ${imdbId}, falling back to TMDB similar`);
      return res.redirect(`/api/movies/${id}/similar`);
    }

    // Convert Trakt movie data to our Movie format with TMDB data (full enrichment)
    const movies: Movie[] = await processWithConcurrencyLimit(
      traktData.slice(0, 12) as TraktMovie[],
      async (traktMovie: TraktMovie) => {
        try {
          // Get TMDB data for each recommended movie using its IMDB ID
          const tmdbMovieResponse = await tmdbGet(`/find/${traktMovie.ids.imdb}`, {
            params: {
              api_key: TMDB_API_KEY,
              external_source: 'imdb_id'
            },
            timeout: 5000
          });

          const tmdbResults = tmdbMovieResponse.data.movie_results;
          if (tmdbResults.length === 0) {
            return null; // Skip if not found in TMDB
          }

          const tmdbMovieData = tmdbResults[0];
          const releaseYear = extractYearFromRequest(tmdbMovieData);

          // Check Plex availability and rating key (single-item — TMDB ID resolved dynamically)
          const singleBatch = await batchCheckPlexStatus([tmdbMovieData.id]);
          const { isAvailable, isManualOverride, ratingKey } = await getPlexStatus(singleBatch, tmdbMovieData.id, tmdbMovieData.title, releaseYear);

          // Get additional movie data including RT ratings and content rating
          let rottenTomatoesRatings = undefined;
          let contentRating: string | undefined;
          const movieImdbId = traktMovie.ids.imdb;

          try {
            // Get content rating from movie releases
            const releasesResponse = await tmdbGet<{
              results: { iso_3166_1: string; release_dates: { certification?: string }[] }[];
            }>(`/movie/${tmdbMovieData.id}/release_dates`, {
              params: { api_key: TMDB_API_KEY }
            });

            const usReleases = releasesResponse.data.results.find((country: { iso_3166_1: string; release_dates: { certification?: string }[] }) => country.iso_3166_1 === 'US');
            if (usReleases && usReleases.release_dates.length > 0) {
              contentRating = usReleases.release_dates[0].certification || undefined;
            }
          } catch (error) {
            logger.warn(`Could not fetch content rating for movie ${tmdbMovieData.id}:`, error);
          }

          // Get Rotten Tomatoes ratings if OMDb is configured and we have an IMDB ID.
          // Goes through rottenTomatoesService rather than calling OMDb directly:
          // this used to be a bare axios GET against OMDb over *plaintext HTTP*, with
          // no cache, no request dedup and no retry, so it put the API key on the wire
          // and burned the shared daily quota on every uncached shelf render. The
          // service is HTTPS and owns the caching/dedup/backoff (and the failure TTL).
          if (movieImdbId) {
            try {
              rottenTomatoesRatings = await rottenTomatoesService.fetchRatings(movieImdbId);
            } catch (omdbError) {
              logger.warn(`Could not fetch OMDb data for IMDB ID ${movieImdbId}:`, omdbError);
            }
          }

          return {
            ...tmdbMovieData,
            isAvailableOnPlex: isAvailable,
            isManualOverride,
            ...(ratingKey && { ratingKey }),
            rotten_tomatoes: rottenTomatoesRatings,
            content_rating: contentRating,
            traktRating: traktMovie.rating || null,
            traktVotes: traktMovie.votes || null,
            traktSlug: traktMovie.ids.slug || null
          };
        } catch (error) {
          logger.warn(`Could not fetch TMDB data for Trakt movie ${traktMovie.ids.imdb}:`, error);
          return null;
        }
      },
      { concurrency: TMDB_ENRICH_CONCURRENCY, retries: 0 }
    );

    // Filter out null results
    const enrichedMovies = movies.filter(movie => movie !== null);

    // Cache the enriched results (excluding blocked movies check which should be dynamic)
    if (enrichedMovies.length > 0) {
      await apiCacheService.setCachedResponse('related_movies_enriched', enrichedMovies, id);
      logger.debug(`📦 Cached ${enrichedMovies.length} enriched recommendations for movie ${id}`);
    }

    // Franchise entries first, then filter out blocked + low-notability movies
    const merged = await withCollectionFirst(id, enrichedMovies as Movie[], TMDB_API_KEY, { refreshPlex: true });
    const notBlocked = await filterBlockedMovies(merged);
    const validMovies = await filterByNotability(notBlocked, 'movie', 'recommendations');

    logger.info(`✅ Returning ${validMovies.length} Trakt-powered recommendations for ${id}`);

    res.json({
      results: validMovies,
      source: 'trakt',
      total_results: validMovies.length
    });
  } catch (error) {
    logger.error('Error fetching Trakt recommendations:', error);

    // Fallback to TMDB similar movies on error
    logger.info('🔄 Trakt failed, falling back to TMDB similar movies');
    return res.redirect(`/api/movies/${id}/similar`);
  }
});

export default router;
