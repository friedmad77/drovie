import { Router, Response } from 'express';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import tmdbCacheService from '../services/tmdbCacheService';
import rottenTomatoesService from '../services/rottenTomatoesService';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';

const router = Router();
const logger = createServiceLogger('RatingsBatch');

const MAX_BATCH_SIZE = 50;
const RT_CONCURRENCY = 5;

interface RatingsBatchItem {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
}

interface RatingResult {
  vote_average: number | null;
  rotten_tomatoes: { critics_score: number | undefined; audience_score: number | undefined } | null;
}

/**
 * POST /ratings/batch
 * Returns TMDB vote_average + RT critics/audience scores from cache only.
 */
router.post('/ratings/batch', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { items } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'items array is required and must be non-empty' });
    }

    if (items.length > MAX_BATCH_SIZE) {
      return res.status(400).json({ error: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}` });
    }

    logger.info(`Batch ratings request for ${items.length} items`);

    // Step 1: Build cache queries and look up TMDB cache entries
    const cacheQueries = (items as RatingsBatchItem[]).map((item) => ({
      tmdb_id: item.tmdbId,
      media_type: item.mediaType as 'movie' | 'tv',
    }));

    const { cached } = await tmdbCacheService.getOrFetchItems(cacheQueries);

    // Step 2: Build list of items that have an IMDB ID for RT lookup
    const rtLookups: { key: string; imdbId: string }[] = [];
    const results: Record<string, RatingResult> = {};

    for (const item of items as RatingsBatchItem[]) {
      const key = `${item.mediaType}-${item.tmdbId}`;
      const cacheKey = `${item.mediaType}_${item.tmdbId}`;
      const cachedItem = cached.get(cacheKey);

      const vote_average = cachedItem?.vote_average ?? null;
      results[key] = { vote_average, rotten_tomatoes: null };

      // Extract imdb_id from the full TMDB response stored in cache
      const imdbId = cachedItem?.tmdb_response?.imdb_id as string | undefined;
      if (imdbId) {
        rtLookups.push({ key, imdbId });
      }
    }

    // Step 3: Fetch RT ratings with concurrency limiting (full fetch with caching)
    if (rtLookups.length > 0) {
      logger.debug(`Looking up RT ratings for ${rtLookups.length} items (concurrency: ${RT_CONCURRENCY})`);

      const rtResults = await processWithConcurrencyLimit(
        rtLookups,
        async (lookup) => {
          const ratings = await rottenTomatoesService.fetchRatings(lookup.imdbId);
          return { key: lookup.key, ratings };
        },
        { concurrency: RT_CONCURRENCY, delayBetweenBatches: 0, retries: 0 }
      );

      for (const rtResult of rtResults) {
        if (rtResult && rtResult.ratings) {
          results[rtResult.key].rotten_tomatoes = {
            critics_score: rtResult.ratings.critics_score,
            audience_score: rtResult.ratings.audience_score,
          };
        }
      }
    }

    logger.info(`Batch ratings complete: ${Object.keys(results).length} results`);
    return res.json({ results });
  } catch (error) {
    // Capture upstream status + axios code in the log line so
    // mystery `[ratings] batch fetch failed` messages on the iOS
    // client trace back to the actual TMDB/OMDb failure. The fields
    // stay server-side — `code` like ECONNREFUSED would leak
    // infrastructure detail to clients.
    const axiosErr = error as { response?: { status?: number }; code?: string };
    const upstreamStatus = axiosErr?.response?.status;
    const code = axiosErr?.code;
    logger.error(
      `Batch ratings error (upstreamStatus=${upstreamStatus ?? 'n/a'} code=${code ?? 'n/a'}):`,
      error
    );
    return res.status(500).json({ error: 'Failed to fetch batch ratings' });
  }
});

export default router;
