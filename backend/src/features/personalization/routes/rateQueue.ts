// GET /api/taste/rate-queue — watched-but-unrated titles for the web
// "Sharpen your picks" shelf (PLX-337).
//
// Query: limit (1-30, default 12); skip=movie:550,tv:1399 for titles the
// client has already passed on (it keeps skips locally; there is no skip
// signal kind).

import express from 'express';
import { requireAuth, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import rateQueueService, { RATE_QUEUE_DEFAULT_LIMIT } from '../services/rateQueueService';

const logger = createServiceLogger('Personalization-RateQueueRoute');
const router = express.Router();

const SKIP_KEY = /^(movie|tv):\d+$/;
const MAX_SKIPS = 200;

export function parseSkips(raw: unknown): Set<string> {
  if (typeof raw !== 'string' || raw.length === 0) return new Set();
  return new Set(raw.split(',').map(s => s.trim()).filter(s => SKIP_KEY.test(s)).slice(0, MAX_SKIPS));
}

router.get('/rate-queue', requireAuth, async (req: AuthenticatedRequest, res) => {
  const rawLimit = typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) : RATE_QUEUE_DEFAULT_LIMIT;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : RATE_QUEUE_DEFAULT_LIMIT;
  try {
    res.json(await rateQueueService.getQueue(req.user!.id, limit, parseSkips(req.query.skip)));
  } catch (error) {
    logger.error('Error building rate queue:', error);
    res.status(500).json({ error: 'Failed to build rate queue' });
  }
});

export default router;
