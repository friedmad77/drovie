import express, { Request, Response } from 'express';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import { processorStatusService } from '../services/processorStatusService';

const router = express.Router();

// Router-level, matching putio.ts. Admin only.
router.use(authenticateToken);
router.use(requireAdmin);

/**
 * GET /api/processor/status
 *
 * Cached snapshot of putio-statusd. Always 200 — an unreachable daemon is a
 * missing view, not a server error, so clients branch on `reachable`.
 */
router.get('/status', (_req: Request, res: Response) => {
  res.json(processorStatusService.getSnapshot());
});

export default router;
