import { Router } from 'express';
import { createServiceLogger } from '../../../utils/logger';
import plexSearchService from '../../plex/services/plexSearchService';
import plexStreamingService from '../../plex/services/plexStreamingService';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';

const logger = createServiceLogger('TVWatchStatus');
const router = Router();

// Get episode watch status
router.get('/watch-status/episode/:ratingKey', authenticateToken, async (req, res) => {
  const { ratingKey } = req.params;
  const user = (req as AuthenticatedRequest).user;

  if (!user?.plexToken) {
    return res.status(401).json({ error: 'Plex token required' });
  }

  try {
    const watchStatus = await plexSearchService.getUserEpisodeWatchStatus(ratingKey, user.plexToken);
    return res.json({
      ratingKey,
      ...watchStatus
    });
  } catch (error) {
    logger.error('Error getting episode watch status:', error);
    return res.status(500).json({ error: 'Failed to get episode watch status' });
  }
});

/**
 * Set episode watched status (scrobble/unscrobble)
 * POST /api/tv-shows/watch-status/episode/:ratingKey
 * Body: { watched: boolean }
 */
router.post('/watch-status/episode/:ratingKey', authenticateToken, async (req, res) => {
  const { ratingKey } = req.params;
  const { watched } = req.body;
  const user = (req as AuthenticatedRequest).user;

  if (!user?.plexToken) {
    return res.status(401).json({ error: 'No Plex token available' });
  }

  if (typeof watched !== 'boolean') {
    return res.status(400).json({ error: 'watched must be a boolean' });
  }

  if (!ratingKey) {
    return res.status(400).json({ error: 'Rating key is required' });
  }

  try {
    // Call the Plex service to set watched status
    const success = await plexStreamingService.setWatchedStatus(ratingKey, watched, user.plexToken);

    if (!success) {
      return res.status(500).json({ error: 'Failed to update watch status in Plex' });
    }

    logger.info(`Episode watch status updated: ratingKey=${ratingKey}, watched=${watched}, userId=${user.id}`);

    return res.json({
      success: true,
      ratingKey,
      isWatched: watched
    });

  } catch (error) {
    logger.error('Error setting episode watch status:', error);
    return res.status(500).json({ error: 'Failed to set episode watch status' });
  }
});

export default router;
