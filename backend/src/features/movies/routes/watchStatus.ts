import { Router } from 'express';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import plexSearchService from '../../plex/services/plexSearchService';
import plexStreamingService from '../../plex/services/plexStreamingService';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { processWithConcurrencyLimit } from '../../../shared/utils/concurrency';
import { createServiceLogger } from '../../../utils/logger';

const router = Router();
const logger = createServiceLogger('Movies-WatchStatus');



router.get('/watch-status/movie/:tmdbId', authenticateToken, async (req, res) => {
  const { tmdbId } = req.params;
  const user = (req as AuthenticatedRequest).user;

  if (!user?.plexToken) {
    logger.info(`❌ WATCH STATUS: User ${user?.username || user?.id} has no Plex token`);
    return res.status(401).json({ error: 'Plex token required' });
  }

  try {
    const tmdbIdNumber = parseInt(tmdbId);
    
    // First, get the movie name from TMDB for better logging
    let movieName = `TMDB ID ${tmdbId}`;
    let movieYear: string | null = null;
    try {
      const TMDB_API_KEY = await configHelper.getTmdbApiKey();
      if (TMDB_API_KEY) {
        const tmdbResponse = await tmdbGet(`/movie/${tmdbId}`, {
          params: { api_key: TMDB_API_KEY },
          timeout: 5000
        });
        if (tmdbResponse.data?.title) {
          movieName = tmdbResponse.data.title;
          movieYear = tmdbResponse.data.release_date ? new Date(tmdbResponse.data.release_date).getFullYear().toString() : null;
        }
      }
    } catch (tmdbError) {
      // If TMDB fails, continue with the ID - don't fail the watch status check
      const errorMessage = tmdbError instanceof Error ? tmdbError.message : 'Unknown error';
      logger.warn(`⚠️ WATCH STATUS: Failed to fetch movie name from TMDB for ID ${tmdbId}: ${errorMessage}`);
    }

    const movieDisplayName = movieYear ? `${movieName} (${movieYear})` : movieName;
    logger.info(`📺 WATCH STATUS: Checking movie "${movieDisplayName}" for user ${user?.username || user?.id}`);

    // Try to find the movie using the stored rating key from our requests database
    const requestQuery = `
      SELECT plex_movie_key, title, year
      FROM requests 
      WHERE tmdb_id = $1 
        AND plex_available = true 
        AND plex_movie_key IS NOT NULL
      LIMIT 1
    `;
    
    const requestResult = await pool.query(requestQuery, [tmdbIdNumber]);
    
    if (requestResult.rows.length > 0) {
      const request = requestResult.rows[0];
      logger.info(`✅ WATCH STATUS: Found stored rating key "${request.plex_movie_key}" for movie "${movieDisplayName}" from requests database`);
      
      const watchStatus = await plexSearchService.getUserMovieWatchStatus(request.plex_movie_key, user.plexToken);
      
      return res.json({
        tmdbId: tmdbIdNumber,
        ...watchStatus,
        plexRatingKey: request.plex_movie_key
      });
    }

    // If not found in requests database, check the plex_movies database (from sync service)
    logger.info(`🔍 WATCH STATUS: Movie "${movieDisplayName}" not in requests database, checking Plex sync database...`);
    
    const plexMovieQuery = `
      SELECT plex_rating_key, title, year
      FROM plex_movies 
      WHERE tmdb_id = $1 
        AND is_active = true
      ORDER BY synced_at DESC
      LIMIT 1
    `;
    
    const plexMovieResult = await pool.query(plexMovieQuery, [tmdbIdNumber]);
    
    if (plexMovieResult.rows.length > 0) {
      const plexMovie = plexMovieResult.rows[0];
      logger.info(`✅ WATCH STATUS: Found movie "${movieDisplayName}" with rating key "${plexMovie.plex_rating_key}" from Plex sync database (by TMDB ID)`);
      
      const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexMovie.plex_rating_key, user.plexToken);
      
      return res.json({
        tmdbId: tmdbIdNumber,
        ...watchStatus,
        plexRatingKey: plexMovie.plex_rating_key
      });
    }

    // TMDB ID lookup failed, try title + year fallback search
    if (movieYear) {
      logger.info(`🔄 WATCH STATUS: TMDB ID lookup failed, trying title + year fallback for "${movieName}" (${movieYear})`);
      
      const titleYearQuery = `
        SELECT plex_rating_key, title, year, tmdb_id
        FROM plex_movies 
        WHERE LOWER(title) = LOWER($1) 
          AND year = $2 
          AND is_active = true
        ORDER BY synced_at DESC
        LIMIT 1
      `;
      
      const titleYearResult = await pool.query(titleYearQuery, [movieName, parseInt(movieYear)]);
      
      if (titleYearResult.rows.length > 0) {
        const plexMovie = titleYearResult.rows[0];
        logger.info(`✅ WATCH STATUS: Found movie "${movieDisplayName}" with rating key "${plexMovie.plex_rating_key}" from Plex sync database (by title + year)`);
        
        // Update the TMDB ID in the sync database if it's missing
        if (!plexMovie.tmdb_id) {
          try {
            await pool.query(
              'UPDATE plex_movies SET tmdb_id = $1 WHERE plex_rating_key = $2',
              [tmdbIdNumber, plexMovie.plex_rating_key]
            );
          } catch (updateError) {
            logger.warn(`⚠️ WATCH STATUS: Failed to update TMDB ID for movie "${movieDisplayName}":`, updateError);
          }
        }
        
        const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexMovie.plex_rating_key, user.plexToken);
        
        return res.json({
          tmdbId: tmdbIdNumber,
          ...watchStatus,
          plexRatingKey: plexMovie.plex_rating_key
        });
      }
    }

    // Final fallback: search live Plex API and cache the result
    logger.info(`🔍 WATCH STATUS: Movie "${movieDisplayName}" not found in sync database, trying live Plex API fallback...`);
    
    try {
      const plexAvailability = await plexSearchService.getMovieAvailabilityWithRatingKey(movieName, movieYear || undefined, tmdbIdNumber);

      if (plexAvailability.isAvailable && plexAvailability.ratingKey) {
        logger.info(`✅ WATCH STATUS: Found movie "${movieDisplayName}" on live Plex API with rating key "${plexAvailability.ratingKey}"`);
        
        // Cache this movie in our sync database for future lookups
        try {
          await pool.query(`
            INSERT INTO plex_movies (plex_rating_key, plex_library_key, title, year, tmdb_id, is_active, synced_at)
            VALUES ($1, $2, $3, $4, $5, true, CURRENT_TIMESTAMP)
            ON CONFLICT (plex_rating_key) DO UPDATE SET
              plex_library_key = EXCLUDED.plex_library_key,
              tmdb_id = EXCLUDED.tmdb_id,
              synced_at = CURRENT_TIMESTAMP
          `, [plexAvailability.ratingKey, plexAvailability.libraryKey, movieName, parseInt(movieYear || '0'), tmdbIdNumber]);
          
        } catch (cacheError) {
          logger.warn(`⚠️ WATCH STATUS: Failed to cache movie "${movieDisplayName}" in sync database:`, cacheError);
        }
        
        // Get the watch status
        const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexAvailability.ratingKey, user.plexToken);
        
        return res.json({
          tmdbId: tmdbIdNumber,
          ...watchStatus,
          plexRatingKey: plexAvailability.ratingKey
        });
      }
    } catch (plexError) {
      logger.warn(`⚠️ WATCH STATUS: Live Plex API fallback failed for "${movieDisplayName}":`, plexError);
    }

    // No movie found anywhere
    logger.info(`❌ WATCH STATUS: Movie "${movieDisplayName}" not found in requests, sync database, or live Plex API`);
    return res.json({
      tmdbId: tmdbIdNumber,
      isWatched: false
    });

  } catch (error) {
    logger.error('Error getting movie watch status:', error);
    return res.status(500).json({ error: 'Failed to get movie watch status' });
  }
});
router.post('/watch-status/batch', authenticateToken, async (req, res) => {
  const { tmdbIds, refresh } = req.body;
  const user = (req as AuthenticatedRequest).user;
  // If refresh=true, skip the backend cache and fetch fresh data from Plex
  const skipCache = refresh === true;

  if (!user?.plexToken) {
    logger.info(`❌ WATCH STATUS BATCH: User ${user?.username || user?.id} has no Plex token`);
    return res.status(401).json({ error: 'Plex token required' });
  }

  // Store plexToken in const for TypeScript narrowing
  const plexToken = user.plexToken;

  if (!Array.isArray(tmdbIds) || tmdbIds.length === 0) {
    return res.status(400).json({ error: 'tmdbIds must be a non-empty array' });
  }

  // Limit batch size to prevent abuse
  const MAX_BATCH_SIZE = 50;
  const limitedIds = tmdbIds.slice(0, MAX_BATCH_SIZE).map(id => parseInt(String(id))).filter(id => !isNaN(id));

  if (limitedIds.length === 0) {
    return res.status(400).json({ error: 'No valid TMDB IDs provided' });
  }

  try {
    logger.info(`📺 WATCH STATUS BATCH: Checking ${limitedIds.length} movies for user ${user?.username || user?.id}`);

    // Batch query for requests database
    const requestQuery = `
      SELECT tmdb_id, plex_movie_key, title, year
      FROM requests 
      WHERE tmdb_id = ANY($1::int[])
        AND plex_available = true 
        AND plex_movie_key IS NOT NULL
    `;
    
    const requestResult = await pool.query(requestQuery, [limitedIds]);
    const requestMap = new Map<number, { plex_movie_key: string; title: string; year: number | null }>();
    requestResult.rows.forEach((row: { tmdb_id: number; plex_movie_key: string; title: string; year: number | null }) => {
      if (!requestMap.has(row.tmdb_id)) {
        requestMap.set(row.tmdb_id, { plex_movie_key: row.plex_movie_key, title: row.title, year: row.year });
      }
    });

    // Batch query for plex_movies database
    const plexMovieQuery = `
      SELECT DISTINCT ON (tmdb_id) tmdb_id, plex_rating_key, title, year
      FROM plex_movies 
      WHERE tmdb_id = ANY($1::int[])
        AND is_active = true
      ORDER BY tmdb_id, synced_at DESC
    `;
    
    const plexMovieResult = await pool.query(plexMovieQuery, [limitedIds]);
    const plexMovieMap = new Map<number, { plex_rating_key: string; title: string; year: number | null }>();
    plexMovieResult.rows.forEach((row: { tmdb_id: number; plex_rating_key: string; title: string; year: number | null }) => {
      if (!plexMovieMap.has(row.tmdb_id)) {
        plexMovieMap.set(row.tmdb_id, { plex_rating_key: row.plex_rating_key, title: row.title, year: row.year });
      }
    });

    // Get TMDB movie data for titles/years (batch fetch)
    const TMDB_API_KEY = await configHelper.getTmdbApiKey();
    const movieDataMap = new Map<number, { title: string; year: string | null }>();
    
    if (TMDB_API_KEY) {
      // Fetch movie data in parallel with concurrency limit
      await processWithConcurrencyLimit(
        limitedIds,
        async (tmdbId) => {
          try {
            const tmdbResponse = await tmdbGet(`/movie/${tmdbId}`, {
              params: { api_key: TMDB_API_KEY },
              timeout: 5000
            });
            if (tmdbResponse.data?.title) {
              const year = tmdbResponse.data.release_date ? new Date(tmdbResponse.data.release_date).getFullYear().toString() : null;
              movieDataMap.set(tmdbId, { title: tmdbResponse.data.title, year });
            }
          } catch {
            // Silently fail - we'll use fallback data
          }
        },
        { concurrency: 5 }
      );
    }

    // Process each TMDB ID and get watch status
    const results = await processWithConcurrencyLimit(
      limitedIds,
      async (tmdbId) => {
        try {
          // Try requests database first
          const requestData = requestMap.get(tmdbId);
          if (requestData?.plex_movie_key) {
            const watchStatus = await plexSearchService.getUserMovieWatchStatus(requestData.plex_movie_key, plexToken, skipCache);
            return {
              tmdbId,
              ...watchStatus,
              plexRatingKey: requestData.plex_movie_key
            };
          }

          // Try plex_movies database
          const plexMovieData = plexMovieMap.get(tmdbId);
          if (plexMovieData?.plex_rating_key) {
            const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexMovieData.plex_rating_key, plexToken, skipCache);
            return {
              tmdbId,
              ...watchStatus,
              plexRatingKey: plexMovieData.plex_rating_key
            };
          }

          // Fallback: try title + year lookup if we have movie data
          const movieData = movieDataMap.get(tmdbId);
          if (movieData?.year) {
            const titleYearQuery = `
              SELECT plex_rating_key, title, year, tmdb_id
              FROM plex_movies 
              WHERE LOWER(title) = LOWER($1) 
                AND year = $2 
                AND is_active = true
              ORDER BY synced_at DESC
              LIMIT 1
            `;
            
            const titleYearResult = await pool.query(titleYearQuery, [movieData.title, parseInt(movieData.year)]);
            
            if (titleYearResult.rows.length > 0) {
              const plexMovie = titleYearResult.rows[0];
              
              // Ensure plex_rating_key exists
              if (!plexMovie.plex_rating_key) {
                return {
                  tmdbId,
                  isWatched: false
                };
              }
              
              // Update TMDB ID if missing
              if (!plexMovie.tmdb_id) {
                try {
                  await pool.query(
                    'UPDATE plex_movies SET tmdb_id = $1 WHERE plex_rating_key = $2',
                    [tmdbId, plexMovie.plex_rating_key]
                  );
                } catch {
                  // Silently fail
                }
              }
              
              const watchStatus = await plexSearchService.getUserMovieWatchStatus(plexMovie.plex_rating_key, plexToken, skipCache);
              return {
                tmdbId,
                ...watchStatus,
                plexRatingKey: plexMovie.plex_rating_key
              };
            }
          }

          // No movie found - return default
          return {
            tmdbId,
            isWatched: false
          };
        } catch (error) {
          logger.warn(`Error getting watch status for movie ${tmdbId}:`, error);
          return {
            tmdbId,
            isWatched: false
          };
        }
      },
      {
        concurrency: 4, // Capped to avoid ephemeral-port exhaustion against Plex
        delayBetweenBatches: 100
      }
    );

    logger.info(`✅ WATCH STATUS BATCH: Completed for ${results.length} movies`);
    return res.json({ results });

  } catch (error) {
    logger.error('Error getting batch movie watch status:', error);
    return res.status(500).json({ error: 'Failed to get batch movie watch status' });
  }
});
router.post('/watch-status/movie/:tmdbId', authenticateToken, async (req, res) => {
  const { tmdbId } = req.params;
  const { watched } = req.body;
  const user = (req as AuthenticatedRequest).user;

  if (!user?.plexToken) {
    return res.status(401).json({ error: 'No Plex token available' });
  }

  if (typeof watched !== 'boolean') {
    return res.status(400).json({ error: 'watched must be a boolean' });
  }

  const movieTmdbId = parseInt(tmdbId, 10);
  if (isNaN(movieTmdbId)) {
    return res.status(400).json({ error: 'Invalid TMDB ID' });
  }

  try {
    // First, we need to find the Plex rating key for this movie
    // Try requests database first
    const requestResult = await pool.query(
      // `plex_available = true` matches the other two plex_movie_key readers.
      // updatePlexAvailability now COALESCEs the key rather than nulling it, so
      // a row demoted by the reverse check can retain a rating key pointing at
      // content no longer in the library; without this predicate we'd set watch
      // status against that dangling key.
      `SELECT plex_movie_key FROM requests
       WHERE tmdb_id = $1 AND plex_available = true AND plex_movie_key IS NOT NULL
       ORDER BY requested_at DESC LIMIT 1`,
      [movieTmdbId]
    );

    let ratingKey: string | null = requestResult.rows[0]?.plex_movie_key || null;

    // Try plex_movies database if not found
    if (!ratingKey) {
      const plexMovieResult = await pool.query(
        `SELECT plex_rating_key FROM plex_movies
         WHERE tmdb_id = $1 AND is_active = true
         ORDER BY synced_at DESC LIMIT 1`,
        [movieTmdbId]
      );
      ratingKey = plexMovieResult.rows[0]?.plex_rating_key || null;
    }

    if (!ratingKey) {
      return res.status(404).json({ error: 'Movie not found on Plex' });
    }

    // Call the Plex service to set watched status
    const success = await plexStreamingService.setWatchedStatus(ratingKey, watched, user.plexToken);

    if (!success) {
      return res.status(500).json({ error: 'Failed to update watch status in Plex' });
    }

    logger.info(`Watch status updated: tmdbId=${movieTmdbId}, ratingKey=${ratingKey}, watched=${watched}, userId=${user.id}`);

    return res.json({
      success: true,
      tmdbId: movieTmdbId,
      ratingKey,
      isWatched: watched
    });

  } catch (error) {
    logger.error('Error setting movie watch status:', error);
    return res.status(500).json({ error: 'Failed to set movie watch status' });
  }
});

export default router;
