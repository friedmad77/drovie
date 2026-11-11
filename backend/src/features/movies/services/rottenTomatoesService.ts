/**
 * Rotten Tomatoes Service
 * Handles RT rating lookups with request deduplication and caching
 * Extracted from movies.ts lines 30, 491-609
 */

import axios from 'axios';
import configHelper from '../../../shared/utils/configHelper';
import movieCacheService from './movieCacheService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('RottenTomatoes');
const OMDB_BASE_URL = 'https://www.omdbapi.com';

/**
 * TTL for a negative entry written because the OMDb call *failed*, as opposed
 * to succeeding with no RT rating.
 *
 * Both outcomes are negatives that readers surface as `undefined`, and both are
 * authoritative for their TTL. The path that matters for the shelves is the
 * client's: a card whose payload lacks `rotten_tomatoes` gets enriched, and
 * `MovieCacheContext.enrichMovie` then unconditionally calls
 * `/enrich/:movieId/rotten-tomatoes` → `fetchRatings`, which returns early on a
 * fresh negative without ever reaching OMDb. Sharing the default 24h TTL
 * therefore turned one rate-limited minute into a day of missing RT badges for
 * every title caught in that burst, on recently-added, pending-approvals and
 * user-requests alike.
 *
 * Three limits worth knowing, none addressed here:
 *  - `fetchRatingsCacheOnly` (the server-side shelf path) never calls OMDb at
 *    all, so a shorter TTL yields "no row" rather than a score. It relies on
 *    some other request having warmed a positive entry first.
 *  - The `*_enriched` shelf caches persist a badge-less payload for the full
 *    `cache_movie_data_hours`, so the first paint can still lack RT even once
 *    the underlying entry recovers.
 *  - The client's own in-memory entry (`ENRICHED_MOVIE_TTL_MS`, 24h) short-
 *    circuits `enrichMovie` before it re-requests RT. A card enriched *during*
 *    an outage therefore stays blank in that tab for a day no matter how short
 *    this TTL is. Reload the page when verifying a fix.
 *
 * Still cached rather than skipped: not writing anything would let a
 * rate-limited OMDb be hammered by every subsequent page render. 15 minutes is
 * short enough to self-heal well inside a browsing session and long enough to
 * absorb a burst.
 */
export const FAILED_LOOKUP_TTL_SECONDS = 15 * 60;

/** A cached RT score. */
export interface RottenTomatoesRatings {
  critics_score?: number;
  audience_score?: number;
}

/**
 * Marker stored instead of `null` when a lookup *failed*, so provenance is
 * recorded in the value rather than inferred from the TTL.
 *
 * The three stored shapes are:
 *   `{ critics_score, audience_score }` — a real score
 *   `null`                             — OMDb answered; this film has no RT rating
 *   `RT_LOOKUP_FAILED_MARKER`          — the lookup failed; retry after the short TTL
 *
 * `null` deliberately keeps its old meaning. ~11k rows already hold it and every
 * reader treats it as "no rating", so nothing needs migrating and legacy rows
 * degrade to "absent" — the safe reading. Calling them failures instead would
 * re-fetch the whole backlog and exhaust OMDb's daily quota, which is the
 * failure this machinery exists to prevent.
 */
export const RT_LOOKUP_FAILED_MARKER = { __lookupFailed: true } as const;

/** True for the failure marker only — never for `null` or a real score. */
export function isLookupFailureMarker(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { __lookupFailed?: unknown }).__lookupFailed === true
  );
}

/**
 * Normalise a stored value into a usable rating.
 *
 * Both negatives (absent and failed) collapse to `undefined` here, so callers
 * keep their existing contract; the distinction exists for tooling and metrics,
 * not for the rating path.
 */
function toRatings(data: unknown): RottenTomatoesRatings | undefined {
  if (data === null || data === undefined) return undefined;
  if (isLookupFailureMarker(data)) return undefined;
  return data as RottenTomatoesRatings;
}

class RottenTomatoesService {
  // Request deduplication for Rotten Tomatoes API calls
  private requests = new Map<string, Promise<RottenTomatoesRatings | undefined>>();

  /**
   * Fast version - cache-only, no API calls (for list endpoints)
   */
  async fetchRatingsCacheOnly(imdbId?: string): Promise<RottenTomatoesRatings | undefined> {
    if (!imdbId) {
      return undefined;
    }

    // Check database cache only - never make API calls
    const cacheResult = await movieCacheService.apiCacheService.getCachedResponseWithStatus('rotten_tomatoes', imdbId);
    if (cacheResult.exists) {
      return toRatings(cacheResult.data);
    }

    // Not cached - return undefined instead of fetching
    return undefined;
  }

  /**
   * Full version - with API calls (for dedicated RT endpoint only)
   */
  async fetchRatings(imdbId?: string): Promise<RottenTomatoesRatings | undefined> {
    const OMDB_API_KEY = await configHelper.getOmdbApiKey();

    // configHelper nulls out placeholder values, so a plain falsy check is enough.
    if (!imdbId || !OMDB_API_KEY) {
      return undefined;
    }

    // Check database cache first. A fresh negative — absent or failed — is
    // authoritative for its TTL, so neither reaches OMDb.
    const cacheResult = await movieCacheService.apiCacheService.getCachedResponseWithStatus('rotten_tomatoes', imdbId);
    if (cacheResult.exists) {
      return toRatings(cacheResult.data);
    }

    // Check if request is already in progress
    if (this.requests.has(imdbId)) {
      return this.requests.get(imdbId)!;
    }

    // Create and store the API request promise to prevent concurrent calls
    const requestPromise = (async (): Promise<{ critics_score?: number; audience_score?: number } | undefined> => {
      // Retry logic for OMDb API calls
      let lastError: Error | unknown;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const response = await axios.get(OMDB_BASE_URL, {
            params: {
              apikey: OMDB_API_KEY,
              i: imdbId,
              plot: 'short'
            },
            timeout: 8000, // 8 second timeout
          });

          let result: { critics_score?: number; audience_score?: number } | undefined;

          if (response.data.Response === 'True' && response.data.Ratings) {
            const ratings = response.data.Ratings;
            const rottenTomatoesRating = ratings.find((rating: { Source: string; Value: string }) => rating.Source === 'Rotten Tomatoes');

            if (rottenTomatoesRating) {
              const scoreMatch = rottenTomatoesRating.Value.match(/(\d+)%/);
              if (scoreMatch) {
                const criticsScore = parseInt(scoreMatch[1]);
                result = {
                  critics_score: criticsScore,
                  audience_score: undefined // OMDb doesn't provide audience score separately
                };
              }
            }
          }

          // Cache the result in database (even if undefined/null)
          await movieCacheService.apiCacheService.setCachedResponse('rotten_tomatoes', result || null, imdbId);

          return result;
        } catch (error) {
          lastError = error;
          if (attempt === 1) {
            // Only log on first attempt to avoid spam
            const message = error instanceof Error ? error.message : String(error);
            logger.warn(`OMDb API failed: ${message.split('\n')[0]}`); // Only first line
          }

          // If this was the last attempt, don't wait
          if (attempt < 3) {
            // Wait before retrying (exponential backoff)
            await new Promise(resolve => setTimeout(resolve, attempt * 1000));
          }
        }
      }

      // All retries failed - use concise logging
      const errorMessage = lastError instanceof Error ? (lastError as Error).message : String(lastError);
      logger.error(`OMDb API failed after 3 attempts: ${errorMessage.split('\n')[0]}`);

      // Handle specific OMDb API errors
      if (lastError && typeof lastError === 'object' && 'response' in lastError) {
        const axiosError = lastError as { response?: { status?: number } };
        if (axiosError.response?.status === 401) {
          logger.warn('OMDb API authentication failed - check API key');
        } else if (axiosError.response?.status === 429) {
          logger.warn('OMDb API rate limit exceeded');
        }
      }

      // Record the failure explicitly (marker, not bare null) so provenance is
      // stored rather than inferred, and on a short TTL so it retries soon.
      // Still cached at all to avoid hammering a rate-limited OMDb. A failure is
      // NOT evidence that the film has no RT rating.
      await movieCacheService.apiCacheService.setCachedResponse(
        'rotten_tomatoes',
        RT_LOOKUP_FAILED_MARKER,
        imdbId,
        undefined,
        FAILED_LOOKUP_TTL_SECONDS
      );

      return undefined;
    })();

    // Store the promise to prevent concurrent requests
    this.requests.set(imdbId, requestPromise);

    try {
      const result = await requestPromise;
      return result;
    } finally {
      // Clean up the request promise
      this.requests.delete(imdbId);
    }
  }
}

export default new RottenTomatoesService();
