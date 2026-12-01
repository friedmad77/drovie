import { Router, Response, NextFunction } from 'express';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { fetchMovieWithContentRating } from '../../../shared/tmdb/movieDetails';
import jwt from 'jsonwebtoken';
import { Movie } from '../../../shared/types/index';
import configHelper from '../../../shared/utils/configHelper';
import settingsService from '../../admin/services/settingsService';
import auditLogService from '../../admin/services/auditLogService';
import { pool } from '../../../shared/database/db';
import { extractYearFromRequest } from '../../../shared/utils/dateUtils';
import { createServiceLogger } from '../../../utils/logger';
import { handleExternalAPIError } from '../../../shared/utils/apiErrorHandler';
import { filterBlockedMovies } from '../../../shared/utils/blockedContentFilter';
import { TMDBMovie, TMDBSearchResponse } from '../types/tmdb';
import { passesLanguageNotability } from '../../../shared/utils/notabilityFilter';
import { passesRatingGate } from '../../../shared/utils/ratingGate';
import movieCacheService from '../services/movieCacheService';
import rottenTomatoesService from '../services/rottenTomatoesService';
import movieEnrichmentService from '../services/movieEnrichmentService';
import plexSearchService from '../../plex/services/plexSearchService';
import personCacheService, { PersonIncludeType } from '../services/personCacheService';
import { getQualityPopularPeople } from '../services/popularPeopleService';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import { posterUrl, backdropUrl, profileUrl } from '../../../shared/tmdb/imageUrls';

const router = Router();
const logger = createServiceLogger('Movies-Search');

/**
 * Per-request enrichment concurrency. Secondary to the global cap inside
 * `tmdbGet`; keeps one search from monopolising the shared TMDB queue.
 */
const TMDB_ENRICH_CONCURRENCY = 5;


// Search movies via TMDB
router.get('/search', async (req, res) => {
  const {
    query,
    page,
    year,
    primary_release_year,
    region,
    sort_by = 'popularity',
    sort_order = 'desc'
  } = req.query;

  // `?query=a&query=b` arrives as an array; only a single string is a search.
  if (typeof query !== 'string' || !query) {
    return res.status(400).json({ error: 'Search query is required' });
  }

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

    // Build search parameters
    const searchParams: Record<string, string | number | boolean> = {
      api_key: TMDB_API_KEY,
      query: query as string,
      include_adult: !filterAdultContent,
      language: 'en-US',
      region: 'US', // Default to US region to reduce unexpected international results
      page: (page as string) || 1
    };

    // Add optional filters
    if (year) searchParams.year = year as string;
    if (primary_release_year) searchParams.primary_release_year = primary_release_year as string;
    if (region) searchParams.region = region as string; // Override default if specified

    const response = await tmdbGet(`/search/movie`, {
      params: searchParams
    });

    // Fallback: If query returns 0 results and query is 4+ characters, try a shorter prefix
    // This handles cases like "sisu" where TMDB doesn't find exact matches but "si" works
    const resultCount = response.data.results?.length || 0;
    const queryLength = (query as string).length;
    const shouldTriggerFallback = resultCount === 0 && queryLength >= 4;

    if (shouldTriggerFallback) {
      const prefixQuery = (query as string).substring(0, 2);
      const fallbackParams = { ...searchParams, query: prefixQuery, page: '1' }; // Always use page 1 for fallback

      // Extract core search terms (remove punctuation, split by spaces, take first meaningful word)
      const originalQueryLower = (query as string).toLowerCase().trim();
      // First, try to extract meaningful terms after removing punctuation
      let coreTerms = originalQueryLower
        .replace(/[:\-–—,;.!?]/g, ' ') // Replace punctuation with spaces
        .split(/\s+/)
        .filter(term => term.length >= 3); // Only keep terms 3+ chars

      // If no core terms found (e.g., "sisu" has no spaces/punctuation), use the whole query
      // but remove any remaining punctuation
      if (coreTerms.length === 0) {
        const cleanedQuery = originalQueryLower.replace(/[:\-–—,;.!?]/g, '');
        if (cleanedQuery.length >= 3) {
          coreTerms = [cleanedQuery];
        } else {
          // Fallback to first 4 chars if query is too short after cleaning
          coreTerms = [originalQueryLower.substring(0, 4)];
        }
      }

      const primaryTerm = coreTerms[0] || originalQueryLower.substring(0, 4); // Use first meaningful term or first 4 chars

      try {
        const fallbackResponse = await tmdbGet(`/search/movie`, {
          params: fallbackParams
        });

        // Filter results to only include movies that match the core search term(s)
        if (fallbackResponse.data.results?.length > 0) {
          const filteredResults = fallbackResponse.data.results.filter((movie: { title?: string }) => {
            const titleLower = movie.title?.toLowerCase() || '';
            // Match if title contains any of the core terms
            const matches = coreTerms.length > 0
              ? coreTerms.some(term => titleLower.includes(term))
              : titleLower.includes(primaryTerm);

            return matches;
          });

          if (filteredResults.length > 0) {
            response.data.results = filteredResults;
            response.data.total_results = filteredResults.length;
            response.data.total_pages = 1;
          }
        }
      } catch (error) {
        // If fallback fails, continue with empty results
        logger.warn(`Fallback search failed for query "${query}":`, error);
      }
    }

    // Filter out movies without release dates, with zero TMDB scores, and adult
    // content. Language is gated by notability: English films always pass;
    // non-English films must clear the configurable vote_count threshold so
    // well-known foreign titles (e.g. Parasite) appear but the obscure long tail
    // does not. See notabilityFilter.passesLanguageNotability.
    const minForeignVoteCount = await configHelper.getMinForeignVoteCount();
    let filteredMovies = response.data.results.filter((movie: TMDBMovie) =>
      movie.release_date &&
      movie.release_date.trim() !== '' &&
      passesRatingGate(movie) &&
      passesLanguageNotability(movie, minForeignVoteCount) &&
      !movie.adult // Extra safety check for adult content
    );

    // Filter out blocked movies
    filteredMovies = await filterBlockedMovies(filteredMovies, 'search results');

    const movies: Movie[] = (await processWithConcurrencyLimit(
      filteredMovies,
      async (movie: { id: number; title: string; overview: string; poster_path: string | null; release_date: string; vote_average: number; genre_ids: number[]; popularity: number }) => {
        const releaseYear = extractYearFromRequest(movie);

        // Check database for Plex availability first
        let isAvailable = false;
        let isManualOverride = false;
        try {
          const plexCheck = await pool.query(
            'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
            [movie.id]
          );
          if (plexCheck.rows.length > 0) {
            isAvailable = plexCheck.rows[0].is_available;
            isManualOverride = true;
            logger.info(`Database Plex check for "${movie.title}": ${isAvailable}`);
          } else {
            // Fallback to Plex service (though it's not working properly)
            isAvailable = await plexSearchService.isMovieAvailable(movie.title, releaseYear, movie.id);
            isManualOverride = false;
          }
        } catch (error) {
          logger.error('Error checking Plex availability:', error);
          isAvailable = false;
          isManualOverride = false;
        }

        // Update any downloading requests if movie is now available
        if (!isManualOverride && releaseYear !== undefined) {
          await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear.toString(), isAvailable);
        }

        // Fetch IMDB ID, Rotten Tomatoes ratings, and content rating for search results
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
          isAvailableOnPlex: isAvailable,
          isManualOverride: isManualOverride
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
    // This helps with more accurate pagination
    let estimatedTotalResults = originalTotalResults;
    let estimatedTotalPages = originalTotalPages;

    if (originalResultsCount > 0) {
      const filteringRatio = filteredResultsCount / originalResultsCount;
      estimatedTotalResults = Math.ceil(originalTotalResults * filteringRatio);

      // Calculate estimated total pages based on typical page size (20)
      estimatedTotalPages = Math.ceil(estimatedTotalResults / 20);

      logger.info(`Search pagination: page ${currentPage}, filtered ${filteredResultsCount}/${originalResultsCount} results (ratio: ${filteringRatio.toFixed(2)}), estimated total: ${estimatedTotalResults}`);
    }

    // Log search event if user is authenticated
    const authHeader = req.headers.authorization;
    if (authHeader) {
      try {
        const token = authHeader.replace('Bearer ', '');
        const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number; username: string };
        const requestContext = auditLogService.extractRequestContext(req);

        await auditLogService.logEventDirect({
          user_id: decoded.userId,
          username: decoded.username,
          event_type: 'search',
          event_category: 'search',
          event_data: {
            query: query as string,
            results_count: movies.length,
            total_results: estimatedTotalResults,
            page: currentPage,
            filters: { year, primary_release_year, region }
          },
          ...requestContext
        });
      } catch {
        // JWT verification failed, skip audit logging
      }
    }

    // Apply server-side sorting - ALWAYS sort since TMDB search returns by relevance, not popularity
    if (sort_by) {
      movies.sort((a, b) => {
        let aValue: string | number;
        let bValue: string | number;

        switch (sort_by) {
          case 'title':
            aValue = a.title.toLowerCase();
            bValue = b.title.toLowerCase();
            break;
          case 'release_date':
            aValue = new Date(a.release_date).getTime();
            bValue = new Date(b.release_date).getTime();
            break;
          case 'vote_average':
            aValue = a.vote_average;
            bValue = b.vote_average;
            break;
          case 'rotten_tomatoes':
            // Use critics_score if available, otherwise use audience_score, fallback to 0
            aValue = a.rotten_tomatoes?.critics_score ?? a.rotten_tomatoes?.audience_score ?? 0;
            bValue = b.rotten_tomatoes?.critics_score ?? b.rotten_tomatoes?.audience_score ?? 0;
            break;
          case 'popularity':
          default:
            aValue = a.popularity ?? 0;
            bValue = b.popularity ?? 0;
        }

        // Apply sort order
        if (sort_order === 'asc') {
          return aValue < bValue ? -1 : aValue > bValue ? 1 : 0;
        } else {
          return bValue < aValue ? -1 : bValue > aValue ? 1 : 0;
        }
      });
    }
    // Note: Always sort because TMDB search results are by relevance, not popularity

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
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

// Fast search - returns basic movie data without enrichment for immediate display
router.get('/search/fast', async (req, res) => {
  const {
    query,
    page,
    year,
    primary_release_year,
    region
  } = req.query;

  // `?query=a&query=b` arrives as an array; only a single string is a search.
  if (typeof query !== 'string' || !query) {
    return res.status(400).json({ error: 'Search query is required' });
  }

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

    // Build search parameters
    const searchParams: Record<string, string | number | boolean> = {
      api_key: TMDB_API_KEY,
      query: query as string,
      include_adult: !filterAdultContent,
      language: 'en-US',
      region: 'US', // Default to US region to reduce unexpected international results
      page: (page as string) || 1
    };

    // Add optional filters
    if (year) searchParams.year = year as string;
    if (primary_release_year) searchParams.primary_release_year = primary_release_year as string;
    if (region) searchParams.region = region as string; // Override default if specified

    // Create cache key for this search
    const cacheKey = movieCacheService.createSearchCacheKey(searchParams);

    // Check cache first
    let response = movieCacheService.getCachedTMDBSearch(cacheKey) as TMDBSearchResponse | null;

    if (!response || !response.results) {
      const apiResponse = await tmdbGet(`/search/movie`, {
        params: searchParams
      });
      response = apiResponse.data as TMDBSearchResponse;

      // Cache the response
      movieCacheService.cacheTMDBSearch(cacheKey, response);
    }

    // Fallback: If query returns 0 results and query is 4+ characters, try a shorter prefix
    // This handles cases like "sisu" where TMDB doesn't find exact matches but "si" works
    // NOTE: This check runs AFTER cache check so it works for both cached and fresh responses
    if (response.results?.length === 0 && (query as string).length >= 4) {
      const prefixQuery = (query as string).substring(0, 2);
      const fallbackParams = { ...searchParams, query: prefixQuery, page: '1' }; // Always use page 1 for fallback

      // Extract core search terms (remove punctuation, split by spaces, take first meaningful word)
      const originalQueryLower = (query as string).toLowerCase().trim();
      // First, try to extract meaningful terms after removing punctuation
      let coreTerms = originalQueryLower
        .replace(/[:\-–—,;.!?]/g, ' ') // Replace punctuation with spaces
        .split(/\s+/)
        .filter(term => term.length >= 3); // Only keep terms 3+ chars

      // If no core terms found (e.g., "sisu" has no spaces/punctuation), use the whole query
      // but remove any remaining punctuation
      if (coreTerms.length === 0) {
        const cleanedQuery = originalQueryLower.replace(/[:\-–—,;.!?]/g, '');
        if (cleanedQuery.length >= 3) {
          coreTerms = [cleanedQuery];
        } else {
          // Fallback to first 4 chars if query is too short after cleaning
          coreTerms = [originalQueryLower.substring(0, 4)];
        }
      }

      const primaryTerm = coreTerms[0] || originalQueryLower.substring(0, 4); // Use first meaningful term or first 4 chars

      try {
        const fallbackResponse = await tmdbGet(`/search/movie`, {
          params: fallbackParams
        });

        // Filter results to only include movies that match the core search term(s)
        if (fallbackResponse.data.results?.length > 0) {
          const filteredResults = fallbackResponse.data.results.filter((movie: { title?: string }) => {
            const titleLower = movie.title?.toLowerCase() || '';
            // Match if title contains any of the core terms
            const matches = coreTerms.length > 0
              ? coreTerms.some(term => titleLower.includes(term))
              : titleLower.includes(primaryTerm);

            return matches;
          });

          if (filteredResults.length > 0) {
            response.results = filteredResults;
            response.total_results = filteredResults.length;
            response.total_pages = 1;
          }
        }
      } catch (error) {
        // If fallback fails, continue with empty results
        logger.warn(`Fallback search failed for query "${query}":`, error);
      }
    }

    // Filter out movies without release dates and with zero TMDB scores.
    // Language is gated by notability (see /search above): English always
    // passes; non-English must clear the configurable vote_count threshold.
    const minForeignVoteCount = await configHelper.getMinForeignVoteCount();
    let filteredMovies = response.results.filter((movie: TMDBMovie) =>
      movie.release_date &&
      movie.release_date.trim() !== '' &&
      passesRatingGate(movie) &&
      passesLanguageNotability(movie, minForeignVoteCount) &&
      !movie.adult
    );

    // Filter out blocked movies
    filteredMovies = await filterBlockedMovies(filteredMovies, 'fast search results');

    const movies = filteredMovies.map((movie: TMDBMovie) => {
      return {
        id: movie.id,
        title: movie.title,
        overview: movie.overview,
        poster_path: posterUrl(movie.poster_path) ?? null,
        release_date: movie.release_date,
        vote_average: movie.vote_average,
        genre_ids: movie.genre_ids || [],
        popularity: movie.popularity
      };
    });

    res.json({
      results: movies,
      page: response.page,
      total_pages: response.total_pages,
      total_results: response.total_results
    });
  } catch (error) {
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

// Search for people via TMDB
router.get('/search/person', async (req, res) => {
  const { query, page } = req.query;

  // `?query=a&query=b` arrives as an array; only a single string is a search.
  if (typeof query !== 'string' || !query) {
    return res.status(400).json({ error: 'Search query is required' });
  }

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

    const response = await tmdbGet(`/search/person`, {
      params: {
        api_key: TMDB_API_KEY,
        query: query,
        include_adult: !filterAdultContent,
        language: 'en-US',
        page: page || 1
      }
    });

    res.json({
      results: response.data.results.map((person: { id: number; name: string; known_for_department: string; profile_path: string | null; known_for: unknown[] }) => ({
        id: person.id,
        name: person.name,
        known_for_department: person.known_for_department,
        profile_path: profileUrl(person.profile_path) ?? null,
        known_for: person.known_for || []
      })),
      page: response.data.page,
      total_pages: response.data.total_pages,
      total_results: response.data.total_results
    });
  } catch (error) {
    logger.error('Error searching people:', error);
    return res.status(500).json({ error: 'Failed to search people' });
  }
});

/**
 * Single source of truth for how `/person/popular` reads its query string.
 *
 * The auth middleware and the handler MUST agree on what a request is asking
 * for. Only page 1 is cached, so both `?refresh=true` and any `?page>1` skip the
 * cache and force a fresh POPULAR_PEOPLE_FETCH_PAGES-wide TMDB fan-out — five
 * upstream calls per request against the process-wide 8-slot semaphore. Those
 * are the cache-bypassing forms, and they require a token.
 *
 * Parsing once, here, is what keeps the two in sync. Two separately-written
 * predicates would have to agree on every edge of the page parse — `?page=abc`
 * (NaN → 1), `?page=0` (clamps to 1), `?page=999` (clamps to 50), the array form
 * `?page=2&page=1` (String() → "2,1" → parseInt → 2) — and any drift between
 * them is a gap where the handler bypasses the cache on a request the gate
 * waved through unauthenticated.
 */
export function parsePopularPeopleQuery(req: { query: Record<string, unknown> }) {
  // Narrow to a string before parsing rather than `String(...)`. Express's qs
  // parser turns `?page[toString]=2` into `{ toString: '2' }` — an object whose
  // own `toString` is a string, so `String(value)` throws
  // "Cannot convert object to primitive value". That threw inside this
  // middleware on an unauthenticated request: a 500 plus a Sentry event, at up
  // to the 500/min/IP rate limit. Anything not a string (or array of strings)
  // now resolves to page 1 — the cached, anonymous-safe answer, so it fails
  // closed. `?page=2&page=1` keeps its existing meaning (2) via [0].
  const rawPage = req.query.page;
  const pageText =
    typeof rawPage === 'string'
      ? rawPage
      : Array.isArray(rawPage) && typeof rawPage[0] === 'string'
        ? rawPage[0]
        : '';
  // `refresh` needs no such care: a non-string can never `=== 'true'`.
  const forceRefresh = req.query.refresh === 'true';
  const page = Math.min(Math.max(parseInt(pageText, 10) || 1, 1), 50);
  return { page, forceRefresh, bypassesCache: forceRefresh || page > 1 };
}

/**
 * Reading the cached page-1 shelf stays anonymous — PlexDrop fetches this path
 * with `authenticated: false` and sends neither `refresh` nor `page`. Anything
 * that bypasses the cache needs a token.
 *
 * Conditional rather than a blanket `authenticateToken` precisely so that
 * anonymous read keeps working: there is no optional-auth middleware here, and
 * `authenticateToken` 401s any request with no Authorization header.
 */
const requireAuthToBypassPopularPeopleCache = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) =>
  parsePopularPeopleQuery(req as { query: Record<string, unknown> }).bypassesCache
    ? authenticateToken(req, res, next)
    : next();

// Get popular people from TMDB (for Discover page)
router.get('/person/popular', requireAuthToBypassPopularPeopleCache, async (req, res) => {
  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  const { page, forceRefresh } = parsePopularPeopleQuery(req as { query: Record<string, unknown> });

  try {
    // Quality filtering, paging, and caching all live in the shared service so
    // this route and the GraphQL resolver stay consistent.
    const people = await getQualityPopularPeople({ page, forceRefresh });

    // Project to the shelf's response shape (unchanged for existing clients).
    const response = people.map((p) => ({
      id: p.id,
      name: p.name,
      profile_path: p.profile_path,
      known_for_department: p.known_for_department,
      popularity: p.popularity,
    }));

    logger.info(`Returning ${response.length} quality popular people (page ${page})`);
    return res.json(response);
  } catch (error) {
    // Must be handleExternalAPIError, not a bare 500: getQualityPopularPeople
    // rethrows the underlying TMDB rejection when every page in the window
    // fails, and a 429 answered with 500 strips the Retry-After header that
    // PlexDrop reads to back off (backend/src/shared/tmdb/CLAUDE.md, TMDB rule 6).
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

// Search for companies (studios) via TMDB
router.get('/search/company', async (req, res) => {
  const { query, page } = req.query;

  // `?query=a&query=b` arrives as an array; only a single string is a search.
  if (typeof query !== 'string' || !query) {
    return res.status(400).json({ error: 'Search query is required' });
  }

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    const response = await tmdbGet(`/search/company`, {
      params: {
        api_key: TMDB_API_KEY,
        query: query,
        page: page || 1
      }
    });

    res.json({
      results: response.data.results.map((company: { id: number; name: string; logo_path: string | null; origin_country: string }) => ({
        id: company.id,
        name: company.name,
        logo_path: profileUrl(company.logo_path) ?? null,
        origin_country: company.origin_country
      })),
      page: response.data.page,
      total_pages: response.data.total_pages,
      total_results: response.data.total_results
    });
  } catch (error) {
    logger.error('Error searching companies:', error);
    return res.status(500).json({ error: 'Failed to search companies' });
  }
});

// Fast person credits - returns basic movie data without enrichment
router.get('/person/:personId/credits/fast', async (req, res) => {
  const { personId } = req.params;
  const { job } = req.query; // Optional job filter

  if (!personId) {
    return res.status(400).json({ error: 'Person ID is required' });
  }

  const cacheKey = `${personId}:${typeof job === 'string' ? job : ''}`;
  const cached = movieCacheService.getCachedPersonCreditsFast(cacheKey);
  if (cached) {
    logger.debug(`📦 Person credits cache HIT: ${cacheKey}`);
    return res.json(cached);
  }
  logger.debug(`📦 Person credits cache MISS: ${cacheKey}`);

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    const response = await tmdbGet(`/person/${personId}/movie_credits`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US'
      }
    });

    // Combine cast and crew credits with job information
    const castMovies = response.data.cast || [];
    const crewMovies = response.data.crew || [];

    // Create a map to avoid duplicates and track jobs per movie
    const movieMap = new Map();
    const movieJobsMap = new Map(); // Track all jobs for each movie

    // Add cast movies
    castMovies.forEach((movie: { id: number; title: string; overview: string; poster_path: string | null; release_date: string; vote_average: number; vote_count?: number; genre_ids: number[]; popularity: number; original_language?: string; character?: string }) => {
      if (movie.release_date && passesRatingGate(movie)) {
        const jobName = movie.character ? 'Actor' : 'Cast';

        if (!movieMap.has(movie.id)) {
          movieMap.set(movie.id, {
            id: movie.id,
            title: movie.title,
            overview: movie.overview,
            poster_path: posterUrl(movie.poster_path) ?? null,
            release_date: movie.release_date,
            vote_average: movie.vote_average,
            genre_ids: movie.genre_ids || [],
            popularity: movie.popularity || 0,
            // Carried through for the For You notability shelf filter.
            original_language: movie.original_language,
            vote_count: movie.vote_count,
            // Basic data without enrichment
            isAvailableOnPlex: undefined,
            isManualOverride: false,
            imdb_id: undefined,
            rotten_tomatoes: undefined,
            content_rating: undefined
          });
        }

        // Track jobs for this movie
        if (!movieJobsMap.has(movie.id)) {
          movieJobsMap.set(movie.id, new Set());
        }
        movieJobsMap.get(movie.id).add(jobName);
      }
    });

    // Add crew movies and their jobs
    crewMovies.forEach((movie: { id: number; title: string; overview: string; poster_path: string | null; release_date: string; vote_average: number; vote_count?: number; genre_ids: number[]; popularity: number; original_language?: string; job?: string }) => {
      if (movie.release_date && passesRatingGate(movie)) {
        const jobName = movie.job || 'Crew';

        if (!movieMap.has(movie.id)) {
          movieMap.set(movie.id, {
            id: movie.id,
            title: movie.title,
            overview: movie.overview,
            poster_path: posterUrl(movie.poster_path) ?? null,
            release_date: movie.release_date,
            vote_average: movie.vote_average,
            genre_ids: movie.genre_ids || [],
            popularity: movie.popularity || 0,
            // Carried through for the For You notability shelf filter.
            original_language: movie.original_language,
            vote_count: movie.vote_count,
            // Basic data without enrichment
            isAvailableOnPlex: undefined,
            isManualOverride: false,
            imdb_id: undefined,
            rotten_tomatoes: undefined,
            content_rating: undefined
          });
        }

        // Track jobs for this movie
        if (!movieJobsMap.has(movie.id)) {
          movieJobsMap.set(movie.id, new Set());
        }
        movieJobsMap.get(movie.id).add(jobName);
      }
    });

    // Convert map to array and sort by popularity (descending)
    let movies = Array.from(movieMap.values()).sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

    // Create job counts across all movies (before filtering)
    const jobCounts: { [key: string]: Set<number> } = {};
    for (const [movieId, jobs] of movieJobsMap.entries()) {
      for (const j of jobs) {
        if (!jobCounts[j]) {
          jobCounts[j] = new Set();
        }
        jobCounts[j].add(Number(movieId));
      }
    }

    // Apply job filter if specified
    if (job && typeof job === 'string') {
      movies = movies.filter(movie => {
        const movieJobs = movieJobsMap.get(movie.id);
        return movieJobs && movieJobs.has(job);
      });
    }

    // Convert job counts from Sets to numbers and create job-to-movies mapping
    const jobCountsResponse: { [key: string]: number } = {};
    const jobMoviesResponse: { [key: string]: number[] } = {};
    Object.entries(jobCounts).forEach(([j, movieSet]) => {
      jobCountsResponse[j] = movieSet.size;
      jobMoviesResponse[j] = Array.from(movieSet);
    });

    logger.debug(`Person credits: ${personId} - ${movies.length} movies, ${Object.keys(jobCountsResponse).length} jobs`);

    const responseBody = {
      results: movies,
      total_results: movies.length,
      job_counts: jobCountsResponse,
      job_movies: jobMoviesResponse,
      cast_count: castMovies.length,
      crew_count: crewMovies.length
    };
    movieCacheService.cachePersonCreditsFast(cacheKey, responseBody);
    res.json(responseBody);
  } catch (error) {
    logger.error(`Error getting person credits for ${personId}:`, error);
    return res.status(500).json({ error: 'Failed to get person movie credits' });
  }
});

// Fast person TV show credits - returns basic TV show data without enrichment
router.get('/person/:personId/tv-credits/fast', async (req, res) => {
  const { personId } = req.params;

  if (!personId) {
    return res.status(400).json({ error: 'Person ID is required' });
  }

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    const response = await tmdbGet(`/person/${personId}/tv_credits`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US'
      }
    });

    // Combine cast and crew TV show credits
    const castTVShows = response.data.cast || [];
    const crewTVShows = response.data.crew || [];

    // Create a map to avoid duplicates
    const tvShowMap = new Map();

    // Add cast TV shows
    castTVShows.forEach((tvShow: { id: number; name: string; overview: string; poster_path: string | null; first_air_date: string; vote_average: number; genre_ids: number[]; popularity: number; character?: string }) => {
      if (tvShow.first_air_date && passesRatingGate(tvShow)) {
        if (!tvShowMap.has(tvShow.id)) {
          tvShowMap.set(tvShow.id, {
            id: tvShow.id,
            name: tvShow.name,
            title: tvShow.name, // Alias for compatibility
            overview: tvShow.overview,
            poster_path: posterUrl(tvShow.poster_path) ?? null,
            first_air_date: tvShow.first_air_date,
            vote_average: tvShow.vote_average,
            genre_ids: tvShow.genre_ids || [],
            popularity: tvShow.popularity || 0,
            // Basic data without enrichment
            isAvailableOnPlex: undefined,
            isManualOverride: false,
            imdb_id: undefined,
            rotten_tomatoes: undefined,
            content_rating: undefined
          });
        }
      }
    });

    // Add crew TV shows
    crewTVShows.forEach((tvShow: { id: number; name: string; overview: string; poster_path: string | null; first_air_date: string; vote_average: number; genre_ids: number[]; popularity: number; job?: string }) => {
      if (tvShow.first_air_date && passesRatingGate(tvShow)) {
        if (!tvShowMap.has(tvShow.id)) {
          tvShowMap.set(tvShow.id, {
            id: tvShow.id,
            name: tvShow.name,
            title: tvShow.name, // Alias for compatibility
            overview: tvShow.overview,
            poster_path: posterUrl(tvShow.poster_path) ?? null,
            first_air_date: tvShow.first_air_date,
            vote_average: tvShow.vote_average,
            genre_ids: tvShow.genre_ids || [],
            popularity: tvShow.popularity || 0,
            // Basic data without enrichment
            isAvailableOnPlex: undefined,
            isManualOverride: false,
            imdb_id: undefined,
            rotten_tomatoes: undefined,
            content_rating: undefined
          });
        }
      }
    });

    // Convert map to array and sort by popularity (descending)
    const tvShows = Array.from(tvShowMap.values()).sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

    logger.debug(`Person TV credits: ${personId} - ${tvShows.length} TV shows`);

    res.json({
      results: tvShows,
      total_results: tvShows.length,
      cast_count: castTVShows.length,
      crew_count: crewTVShows.length
    });
  } catch (error) {
    logger.error(`Error getting person TV show credits for ${personId}:`, error);
    return res.status(500).json({ error: 'Failed to get person TV show credits' });
  }
});

// Get movie credits for a person via TMDB (with enrichment - SLOW)
router.get('/person/:personId/credits', async (req, res) => {
  const { personId } = req.params;
  const { job } = req.query; // Optional job filter

  if (!personId) {
    return res.status(400).json({ error: 'Person ID is required' });
  }

  const TMDB_API_KEY = await configHelper.getTmdbApiKey();
  if (!TMDB_API_KEY) {
    return res.status(503).json({
      error: 'TMDB service unavailable',
      details: 'TMDB API key not configured'
    });
  }

  try {
    const response = await tmdbGet(`/person/${personId}/movie_credits`, {
      params: {
        api_key: TMDB_API_KEY,
        language: 'en-US'
      }
    });

    // Combine cast and crew credits with job information
    const castMovies = response.data.cast || [];
    const crewMovies = response.data.crew || [];

    // Create a map to avoid duplicates and track jobs per movie
    const movieMap = new Map();
    const movieJobsMap = new Map(); // Track all jobs for each movie

    // Add cast movies
    castMovies.forEach((movie: { id: number; title: string; overview: string; poster_path: string | null; release_date: string; vote_average: number; genre_ids: number[]; popularity: number; character?: string }) => {
      if (movie.release_date && passesRatingGate(movie)) {
        const jobName = movie.character ? 'Actor' : 'Cast';

        if (!movieMap.has(movie.id)) {
          movieMap.set(movie.id, {
            id: movie.id,
            title: movie.title,
            overview: movie.overview,
            poster_path: posterUrl(movie.poster_path) ?? null,
            release_date: movie.release_date,
            vote_average: movie.vote_average,
            genre_ids: movie.genre_ids || [],
            popularity: movie.popularity || 0
          });
        }

        // Track jobs for this movie
        if (!movieJobsMap.has(movie.id)) {
          movieJobsMap.set(movie.id, new Set());
        }
        movieJobsMap.get(movie.id).add(jobName);
      }
    });

    // Add crew movies and their jobs
    crewMovies.forEach((movie: { id: number; title: string; overview: string; poster_path: string | null; release_date: string; vote_average: number; genre_ids: number[]; popularity: number; job?: string }) => {
      if (movie.release_date && passesRatingGate(movie)) {
        const jobName = movie.job || 'Crew';

        if (!movieMap.has(movie.id)) {
          movieMap.set(movie.id, {
            id: movie.id,
            title: movie.title,
            overview: movie.overview,
            poster_path: posterUrl(movie.poster_path) ?? null,
            release_date: movie.release_date,
            vote_average: movie.vote_average,
            genre_ids: movie.genre_ids || [],
            popularity: movie.popularity || 0
          });
        }

        // Track jobs for this movie
        if (!movieJobsMap.has(movie.id)) {
          movieJobsMap.set(movie.id, new Set());
        }
        movieJobsMap.get(movie.id).add(jobName);
      }
    });

    // Convert map to array and sort by popularity (descending)
    let movies = Array.from(movieMap.values()).sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

    // Create job counts across all movies (before filtering)
    const jobCounts: { [key: string]: Set<number> } = {};
    for (const [movieId, jobs] of movieJobsMap.entries()) {
      for (const j of jobs) {
        if (!jobCounts[j]) {
          jobCounts[j] = new Set();
        }
        jobCounts[j].add(Number(movieId));
      }
    }

    // Apply job filter if specified
    if (job && typeof job === 'string') {
      movies = movies.filter(movie => {
        const movieJobs = movieJobsMap.get(movie.id);
        return movieJobs && movieJobs.has(job);
      });
    }

    // Check Plex availability for all movies with throttling to prevent overwhelming Plex server
    const moviesWithPlex = await processWithConcurrencyLimit(
      movies,
      async (movie) => {
        let isAvailable = false;
        let isManualOverride = false;

        try {
          // Check manual availability override first
          const manualResult = await pool.query(
            'SELECT is_available FROM plex_availability WHERE tmdb_id = $1',
            [movie.id]
          );

          if (manualResult.rows.length > 0) {
            isAvailable = manualResult.rows[0].is_available;
            isManualOverride = true;
          } else {
            // Check Plex server if configured
            isAvailable = await plexSearchService.isMovieAvailable(movie.title, movie.release_date?.substring(0, 4), movie.id);

            // Update any downloading requests if movie is now available
            const releaseYear = movie.release_date?.substring(0, 4);
            if (releaseYear) {
              await movieEnrichmentService.updateDownloadingRequestsIfAvailable(movie.title, releaseYear, isAvailable);
            }
          }
        } catch (error) {
          logger.error(`Failed to check Plex availability for movie ${movie.id}:`, error);
        }

        // Try to get additional details for the movie
        let imdbId = null;
        let rottenTomatoesRatings = undefined;
        let contentRating = null;

        try {
          const detail = await fetchMovieWithContentRating(movie.id, TMDB_API_KEY);

          imdbId = detail.imdbId ?? null;

          // Get content rating from release dates
          try {
            contentRating = detail.contentRating ?? null;
          } catch {
            // Content rating is optional, continue without it
          }

          // Fetch Rotten Tomatoes ratings if IMDB ID available
          if (imdbId) {
            rottenTomatoesRatings = await rottenTomatoesService.fetchRatingsCacheOnly(imdbId);
          }
        } catch (error) {
          // If we can't get movie details, just continue without additional data
          logger.error(`Failed to fetch details for movie ${movie.id}:`, error);
        }

        return {
          ...movie,
          imdb_id: imdbId,
          rotten_tomatoes: rottenTomatoesRatings,
          content_rating: contentRating,
          isAvailableOnPlex: isAvailable,
          isManualOverride: isManualOverride
        };
      },
      {
        concurrency: 3, // Limit to 3 concurrent Plex requests
        delayBetweenBatches: 200, // 200ms delay between batches
        retries: 2, // Retry failed requests twice
        retryDelay: 1000 // 1 second base retry delay
      }
    );

    // Convert job counts from Sets to numbers and create job-to-movies mapping
    const jobCountsResponse: { [key: string]: number } = {};
    const jobMoviesResponse: { [key: string]: number[] } = {};
    Object.entries(jobCounts).forEach(([j, movieSet]) => {
      jobCountsResponse[j] = movieSet.size;
      jobMoviesResponse[j] = Array.from(movieSet);
    });

    res.json({
      results: moviesWithPlex,
      total_results: moviesWithPlex.length,
      cast_count: castMovies.filter((m: { release_date: string; vote_average: number; poster_path: string | null }) => m.release_date && passesRatingGate(m)).length,
      crew_count: crewMovies.filter((m: { release_date: string; vote_average: number; poster_path: string | null }) => m.release_date && passesRatingGate(m)).length,
      job_counts: jobCountsResponse,
      job_movies: jobMoviesResponse
    });
  } catch (error) {
    logger.error('Error fetching person movie credits:', error);
    return res.status(500).json({ error: 'Failed to fetch person movie credits' });
  }
});

// Get person details by ID
router.get('/person/:id', async (req, res) => {
  const { id } = req.params;
  const includeParam = req.query.include as string || 'bio';
  const forceRefresh = req.query.refresh === 'true';

  const tmdbId = parseInt(id, 10);
  if (isNaN(tmdbId)) {
    return res.status(400).json({ error: 'Invalid person ID' });
  }

  try {
    // Parse include parameter
    const validIncludes: PersonIncludeType[] = ['bio', 'credits', 'images'];
    const includeOptions: PersonIncludeType[] = includeParam
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter((s): s is PersonIncludeType => validIncludes.includes(s as PersonIncludeType));

    // If no valid includes specified, default to bio
    const include: PersonIncludeType[] = includeOptions.length > 0 ? includeOptions : ['bio'];

    // Fetch person data from cache or TMDB
    const personDetails = await personCacheService.getOrFetchPerson(tmdbId, {
      include,
      forceRefresh,
    });

    if (!personDetails) {
      return res.status(404).json({ error: 'Person not found' });
    }

    // Log audit event for person view
    try {
      await auditLogService.logEvent(req, 'person_view', {
        tmdb_id: tmdbId,
        name: personDetails.name,
        known_for_department: personDetails.known_for_department,
      });
    } catch (auditError) {
      logger.debug('Failed to log person_view audit event:', auditError);
    }

    // Transform profile_path to full URL
    const responseData = {
      ...personDetails,
      profile_path: posterUrl(personDetails.profile_path, 'w500') ?? null,
      // Add full image URLs to credits if included
      combined_credits: personDetails.combined_credits
        ? {
            cast: personDetails.combined_credits.cast.map(credit => ({
              ...credit,
              poster_path: posterUrl(credit.poster_path, 'w185') ?? null,
            })),
            crew: personDetails.combined_credits.crew.map(credit => ({
              ...credit,
              poster_path: posterUrl(credit.poster_path, 'w185') ?? null,
            })),
          }
        : undefined,
      known_for: personDetails.known_for?.map(item => ({
        ...item,
        poster_path: posterUrl(item.poster_path, 'w185') ?? null,
        backdrop_path: backdropUrl(item.backdrop_path, 'w1280') ?? null,
      })),
      images: personDetails.images
        ? {
            profiles: personDetails.images.profiles.map(profile => ({
              ...profile,
              file_path: posterUrl(profile.file_path)!,
            })),
          }
        : undefined,
    };

    return res.json(responseData);
  } catch (error) {
    logger.error(`Error fetching person ${id}:`, error);
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

/**
 * GET /api/movies/person/:id/enriched-credits
 *
 * Get enriched credits for a person with accurate TV episode air dates.
 * This endpoint fetches TV show details to replace premiere dates with
 * actual episode air dates for more accurate sorting.
 *
 * Query params:
 *   - birthYear: Optional birth year to help filter impossible credits
 */
router.get('/person/:id/enriched-credits', async (req, res) => {
  const { id } = req.params;
  const birthYearParam = req.query.birthYear as string | undefined;

  const tmdbId = parseInt(id, 10);
  if (isNaN(tmdbId)) {
    return res.status(400).json({ error: 'Invalid person ID' });
  }

  const birthYear = birthYearParam ? parseInt(birthYearParam, 10) : null;

  try {
    const enrichedCredits = await personCacheService.getEnrichedCredits(
      tmdbId,
      birthYear && !isNaN(birthYear) ? birthYear : null
    );

    if (!enrichedCredits) {
      return res.status(404).json({ error: 'Person credits not found' });
    }

    // Transform poster paths to full URLs
    const responseData = {
      cast: enrichedCredits.cast.map(credit => ({
        ...credit,
        poster_path: posterUrl(credit.poster_path, 'w185') ?? null,
      })),
      crew: enrichedCredits.crew.map(credit => ({
        ...credit,
        poster_path: posterUrl(credit.poster_path, 'w185') ?? null,
      })),
    };

    return res.json(responseData);
  } catch (error) {
    logger.error(`Error fetching enriched credits for person ${id}:`, error);
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});

export default router;
