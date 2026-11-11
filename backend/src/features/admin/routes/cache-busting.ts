import { Router, Request, Response } from 'express';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('CacheBusting');
const router = Router();

// Endpoint to trigger cache busting events
// This can be called by backend services like PlexAvailabilityService
router.post('/bust-cache', (req: Request, res: Response) => {
    const { type, payload } = req.body;
    
    logger.info(`[CacheBusting API] Cache bust event received: ${type}`, payload);
    
    // For now, we'll just log this and return success
    // The frontend will handle cross-tab communication via localStorage
    // In a more sophisticated setup, we could use WebSockets or Server-Sent Events
    
    res.json({
      success: true,
      message: `Cache bust event ${type} processed`,
      timestamp: Date.now()
    });
  }
);

export default router;
