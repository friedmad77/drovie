import { Router } from 'express';
import { authenticateToken } from '../../../shared/middleware/auth';
import { getCapabilities } from '../services/capabilitiesService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('CapabilitiesRoutes');
const router = Router();

/** GET /api/capabilities: which optional integrations are set up (booleans only, any signed-in user). */
router.get('/', authenticateToken, async (_req, res) => {
  try {
    res.json(await getCapabilities());
  } catch (error) {
    logger.error('Failed to read capabilities', error);
    res.status(500).json({ error: 'Failed to read which integrations are set up' });
  }
});

export default router;
