import { Router } from 'express';
import { getAvailabilityService, TorrentSearchNotConfiguredError } from '../../requests/services/availabilityService';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Availability');
const router = Router();

// Get availability settings (admin only)
router.get('/settings', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const service = getAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Availability service not initialized' });
    }

    const status = await service.getStatus();
    res.json(status);
  } catch (error) {
    logger.error('Error getting availability settings:', error);
    res.status(500).json({ error: 'Failed to get availability settings' });
  }
});

// Update availability settings (admin only)
router.put('/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const service = getAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Availability service not initialized' });
    }

    const { enabled, intervalMinutes, batchSize } = req.body;
    await service.updateSettings({
      enabled,
      intervalMinutes,
      batchSize
    });

    res.json({ message: 'Availability settings updated successfully' });
  } catch (error) {
    logger.error('Error updating availability settings:', error);
    res.status(500).json({ error: 'Failed to update availability settings' });
  }
});

// Manually check availability for a specific request (admin only)
router.post('/check/:requestId', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const service = getAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Availability service not initialized' });
    }

    const requestId = parseInt(req.params.requestId, 10);
    if (isNaN(requestId)) {
      return res.status(400).json({ error: 'Invalid request ID' });
    }

    // Silent: admin is actively in the app — push notification is redundant.
    const availability = await service.manualCheck(requestId, true);
    res.json(availability);
  } catch (error) {
    if (error instanceof TorrentSearchNotConfiguredError) {
      return res.status(409).json({ error: error.message, code: 'torrent_search_not_configured' });
    }
    logger.error('Error checking availability:', error);
    res.status(500).json({ error: 'Failed to check availability' });
  }
});

// Trigger availability check for all pending movies (admin only)
router.post('/check-all', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const service = getAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Availability service not initialized' });
    }

    // Run manual check in background (ignores last checked time).
    // Silent: admin-triggered, so push delivery stays the scheduler's job.
    service.checkAvailability(true, true).catch(error => {
      logger.error('Background availability check failed:', error);
    });

    res.json({ message: 'Availability check started in background' });
  } catch (error) {
    logger.error('Error triggering availability check:', error);
    res.status(500).json({ error: 'Failed to trigger availability check' });
  }
});

// Get preview of requests that will be checked (admin only)
router.get('/check-all/preview', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const service = getAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Availability service not initialized' });
    }

    const preview = await service.getCheckPreview();
    res.json(preview);
  } catch (error) {
    logger.error('Error getting availability check preview:', error);
    res.status(500).json({ error: 'Failed to get availability check preview' });
  }
});

// Enhanced availability check with detailed results (admin only)
router.post('/check-all/detailed', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const service = getAvailabilityService();
    if (!service) {
      return res.status(503).json({ error: 'Availability service not initialized' });
    }

    // Silent: admin-triggered detailed check; pushes belong to the scheduler.
    const results = await service.checkAvailabilityDetailed(true);
    res.json(results);
  } catch (error) {
    logger.error('Error triggering detailed availability check:', error);
    res.status(500).json({ error: 'Failed to trigger detailed availability check' });
  }
});

export default router;
