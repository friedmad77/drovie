import express from 'express';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import { healthCheckService } from '../services/healthCheckService';

const router = express.Router();

router.use(authenticateToken);
router.use(requireAdmin);

/**
 * GET /api/health-checks
 *
 * The last timed run (every 5 minutes), re-run first when a setting changed since
 * it or there has been no run yet. Pass `?refresh=true` to run every check now.
 */
router.get('/', async (req, res) => {
  // A refresh, a first look, or a setting saved since the last run all run
  // the checks now; otherwise the timed run's report is current enough.
  if (req.query.refresh === 'true') healthCheckService.markStale();
  const report = await healthCheckService.getFreshReport();
  res.json(report);
});

export default router;
