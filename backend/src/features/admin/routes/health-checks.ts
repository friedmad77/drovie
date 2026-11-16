import express from 'express';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import { healthCheckService } from '../services/healthCheckService';

const router = express.Router();

router.use(authenticateToken);
router.use(requireAdmin);

/**
 * GET /api/health-checks
 *
 * The last timed run (every 5 minutes). `checkedAt` is null until the first
 * run, 30 seconds after boot; pass `?refresh=true` to run every check now.
 */
router.get('/', async (req, res) => {
  const report = req.query.refresh === 'true' || healthCheckService.getReport().checkedAt === null
    ? await healthCheckService.runNow()
    : healthCheckService.getReport();
  res.json(report);
});

export default router;
