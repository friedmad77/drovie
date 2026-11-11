import { Router } from 'express';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import axios from 'axios';
import { pool } from '../../../shared/database/db';
import configHelper from '../../../shared/utils/configHelper';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { extractYearFromRequest } from '../../../shared/utils/dateUtils';
import { createServiceLogger } from '../../../utils/logger';
import { handleExternalAPIError } from '../../../shared/utils/apiErrorHandler';

const router = Router();
const logger = createServiceLogger('Movies-Blocking');


router.post('/:id/block', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const user = req.user!;

    // First get movie details from TMDB to store with the block
    const tmdbApiKey = await configHelper.getTmdbApiKey();
    if (!tmdbApiKey) {
      return res.status(503).json({ error: 'TMDB API key not configured' });
    }

    // Fetch movie details from TMDB
    const tmdbResponse = await tmdbGet(`/movie/${id}`,
      {
        params: { api_key: tmdbApiKey },
        timeout: 10000
      }
    );

    const movie = tmdbResponse.data;

    // Check if movie is already blocked
    const existingBlock = await pool.query(
      'SELECT id FROM blocked_movies WHERE tmdb_id = $1',
      [parseInt(id)]
    );

    if (existingBlock.rows.length > 0) {
      return res.status(409).json({ error: 'Movie is already blocked' });
    }

    // Insert blocked movie record
    await pool.query(`
      INSERT INTO blocked_movies (tmdb_id, title, year, poster_path, reason, blocked_by)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [
      parseInt(id),
      movie.title,
      extractYearFromRequest(movie),
      movie.poster_path,
      reason || null,
      user.username
    ]);

    logger.info(`🚫 Movie "${movie.title}" (${id}) blocked by admin ${user.username}`);
    
    res.json({ 
      success: true, 
      message: `Movie "${movie.title}" has been blocked from search results`,
      blocked_by: user.username
    });

  } catch (error) {
    logger.error('Error blocking movie:', error);
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return res.status(404).json({ error: 'Movie not found in TMDB' });
    }
    return handleExternalAPIError(error, res, 'TMDB', logger);
  }
});
router.delete('/:id/block', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { id } = req.params;
    const user = req.user!;

    // Check if movie is blocked
    const blockedMovie = await pool.query(
      'SELECT title, blocked_by FROM blocked_movies WHERE tmdb_id = $1',
      [parseInt(id)]
    );

    if (blockedMovie.rows.length === 0) {
      return res.status(404).json({ error: 'Movie is not currently blocked' });
    }

    const movie = blockedMovie.rows[0];

    // Remove from blocked movies
    await pool.query(
      'DELETE FROM blocked_movies WHERE tmdb_id = $1',
      [parseInt(id)]
    );

    logger.info(`✅ Movie "${movie.title}" (${id}) unblocked by admin ${user.username}`);
    
    res.json({ 
      success: true, 
      message: `Movie "${movie.title}" has been unblocked and will appear in search results`,
      unblocked_by: user.username,
      previously_blocked_by: movie.blocked_by
    });

  } catch (error) {
    logger.error('Error unblocking movie:', error);
    res.status(500).json({ error: 'Failed to unblock movie' });
  }
});
router.get('/:id/blocked', async (req, res) => {
  try {
    const { id } = req.params;

    const blockedMovie = await pool.query(
      'SELECT blocked_by, blocked_at, reason FROM blocked_movies WHERE tmdb_id = $1',
      [parseInt(id)]
    );

    if (blockedMovie.rows.length === 0) {
      return res.json({ blocked: false });
    }

    const block = blockedMovie.rows[0];
    res.json({ 
      blocked: true,
      blocked_by: block.blocked_by,
      blocked_at: block.blocked_at,
      reason: block.reason
    });

  } catch (error) {
    logger.error('Error checking movie blocked status:', error);
    res.status(500).json({ error: 'Failed to check movie blocked status' });
  }
});
router.get('/blocked/list', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        tmdb_id,
        title,
        year,
        poster_path,
        reason,
        blocked_by,
        blocked_at
      FROM blocked_movies 
      ORDER BY blocked_at DESC
    `);

    res.json(result.rows);

  } catch (error) {
    logger.error('Error fetching blocked movies:', error);
    res.status(500).json({ error: 'Failed to fetch blocked movies' });
  }
});

export default router;
