import { Router, Request, Response } from 'express';
import { getLoginPosterService } from '../services/loginPosterService';
import { createServiceLogger } from '../../../utils/logger';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';

const router = Router();
const logger = createServiceLogger('LoginRoutes');

/**
 * GET /api/login/posters
 * Public endpoint (no authentication required)
 * Returns cached poster data for the login page background
 */
router.get('/posters', async (_req: Request, res: Response) => {
  try {
    const loginPosterService = getLoginPosterService();
    const posterData = await loginPosterService.getLoginPosters();

    res.json(posterData);
  } catch (error) {
    logger.error('Error fetching login posters:', error);
    res.status(500).json({ error: 'Failed to fetch login posters' });
  }
});

/**
 * POST /api/login/posters/refresh
 * Admin endpoint - refresh the poster cache
 */
router.post('/posters/refresh', authenticateToken, requireAdmin, async (_req: Request, res: Response) => {
  try {
    const loginPosterService = getLoginPosterService();
    await loginPosterService.invalidateCache();
    const posterData = await loginPosterService.getLoginPosters();

    res.json({
      message: 'Poster cache refreshed',
      ...posterData
    });
  } catch (error) {
    logger.error('Error refreshing login posters:', error);
    res.status(500).json({ error: 'Failed to refresh login posters' });
  }
});

export default router;
