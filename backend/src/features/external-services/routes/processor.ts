import express, { Request, Response } from 'express';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import { processorStatusService, resolveConfiguredStatusdUrl } from '../services/processorStatusService';
import { fetchProcessorStatus, normalizeStatusdUrl } from '../services/processorStatusClient';

/** What the admin sees for each way a Test can fail. */
const UNREACHABLE_MESSAGES: Record<string, string> = {
  refused: 'Nothing is answering at that address. Check that Drovie Downloader is running and the address is right.',
  timeout: 'The address did not answer in time.',
  no_reading: 'Drovie Downloader is starting up. Try again in a few seconds.',
  bad_response: 'Something answered, but it is not Drovie Downloader\'s status service.',
};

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

/**
 * POST /api/processor/test  { url?: string }
 *
 * One live request against a status address: the one the admin typed but
 * hasn't saved yet, or the address Drovie would use now. Always 200 unless
 * the typed address is not an http(s) URL; clients branch on `reachable`.
 */
router.post('/test', async (req: Request, res: Response) => {
  const typed = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  let url: string;
  if (typed) {
    const normalized = normalizeStatusdUrl(typed);
    if (!normalized) {
      return res.status(400).json({
        reachable: false,
        reason: 'invalid_url',
        message: 'Enter an address starting with http:// or https://, for example http://downloader:9494.',
      });
    }
    url = normalized;
  } else {
    url = await resolveConfiguredStatusdUrl();
  }

  const result = await fetchProcessorStatus(url);
  if (result.reachable) {
    const { status } = result;
    return res.json({
      reachable: true,
      url,
      state: status.state,
      schedule: status.schedule,
      last_run: status.last_run,
      message: `Connected. Drovie Downloader is ${status.state}.`,
    });
  }
  return res.json({
    reachable: false,
    url,
    reason: result.reason,
    message: UNREACHABLE_MESSAGES[result.reason] ?? 'Could not reach Drovie Downloader.',
  });
});

export default router;
