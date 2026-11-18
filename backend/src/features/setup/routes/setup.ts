import { Router, Response, NextFunction } from 'express';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { setupService, SetupError } from '../services/setupService';
import { isSetupCompleted, isSetupCodeRequired } from '../services/ownerService';
import { addReminder, isSkippableStep } from '../services/setupReminderService';
import { detectBundledJackett } from '../services/bundledJackettService';
import { storageSetupService } from '../services/storageSetupService';
import { plexWebhookSetupService } from '../services/plexWebhookSetupService';
import { createServiceLogger } from '../../../utils/logger';
import apnsService from '../../external-services/services/apnsService';

const logger = createServiceLogger('SetupRoutes');
const router = Router();

/**
 * First-run setup wizard (PLX-212).
 *
 * The owner claim itself happens at sign-in: on a fresh install the first
 * Plex account to sign in becomes the owner and admin (see ownerService).
 * The steps below are admin-only and lock once setup is completed; after
 * that the same values are edited on the Settings page.
 */

function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof SetupError) {
    return res.status(error.status).json({ error: error.message });
  }
  logger.error(fallback, error);
  return res.status(500).json({ error: fallback });
}

async function requireSetupOpen(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (await isSetupCompleted()) {
      return res.status(409).json({ error: 'Setup is already complete. Change these values in Settings.' });
    }
    next();
  } catch (error) {
    sendError(res, error, 'Failed to read setup state');
  }
}

/** Public: lets the login screen say "sign in to claim this server" and the app show the wizard. */
router.get('/status', async (_req, res) => {
  try {
    const status = await setupService.getStatus();
    res.set('Cache-Control', 'no-store');
    res.json({ claimed: status.claimed, completed: status.completed, setupCodeRequired: await isSetupCodeRequired() });
  } catch (error) {
    sendError(res, error, 'Failed to read setup state');
  }
});

const ownerOnly = [authenticateToken, requireAdmin, requireSetupOpen];

router.get('/state', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await setupService.getStatus());
  } catch (error) {
    sendError(res, error, 'Failed to read setup state');
  }
});

router.get('/servers', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ servers: await setupService.listServers(req.user?.plexToken) });
  } catch (error) {
    sendError(res, error, 'Failed to list Plex servers');
  }
});

router.post('/server', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const { machineIdentifier, uri } = req.body ?? {};
  if (typeof machineIdentifier !== 'string' || typeof uri !== 'string') {
    return res.status(400).json({ error: 'machineIdentifier and uri are required' });
  }
  try {
    res.json(await setupService.selectServer(req.user?.plexToken, machineIdentifier, uri));
  } catch (error) {
    sendError(res, error, 'Failed to save the Plex server');
  }
});

router.post('/tmdb', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const { apiKey } = req.body ?? {};
  if (typeof apiKey !== 'string') {
    return res.status(400).json({ error: 'apiKey is required' });
  }
  try {
    await setupService.saveTmdbKey(apiKey);
    res.json({ ok: true });
  } catch (error) {
    sendError(res, error, 'Failed to save the TMDB key');
  }
});

router.post('/app-url', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const { appUrl } = req.body ?? {};
  if (typeof appUrl !== 'string') {
    return res.status(400).json({ error: 'appUrl is required' });
  }
  try {
    res.json({ appUrl: await setupService.saveAppUrl(appUrl) });
  } catch (error) {
    sendError(res, error, 'Failed to save the app address');
  }
});

router.get('/integrations', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await setupService.getIntegrations());
  } catch (error) {
    sendError(res, error, 'Failed to read integrations');
  }
});

router.post('/integrations', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Send the integrations as a JSON object' });
  }
  try {
    res.json(await setupService.saveIntegrations(body));
  } catch (error) {
    sendError(res, error, 'Failed to save integrations');
  }
});

/** The optional Plex webhook (PLX-343): is it on, and is there a key? */
router.get('/plex-webhook', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await plexWebhookSetupService.getStatus());
  } catch (error) {
    sendError(res, error, 'Failed to read the Plex webhook settings');
  }
});

/**
 * Turn the webhook on with a fresh key and return the URL to paste into
 * Plex. Built from the saved app address; `fallbackAppUrl` (the address the
 * browser is on) is used only when none was saved.
 */
router.post('/plex-webhook', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const fallback = req.body?.fallbackAppUrl;
  try {
    const saved = (await setupService.getStatus()).appUrl;
    const candidate = saved || (typeof fallback === 'string' ? fallback : null);
    const appUrl = candidate && /^https?:\/\/[^\s/]+/.test(candidate) ? candidate : null;
    if (!appUrl) {
      return res.status(400).json({ error: 'Set Drovie\'s address first (the Address step), so Plex knows where to send events.' });
    }
    res.json(await plexWebhookSetupService.enable(appUrl));
  } catch (error) {
    sendError(res, error, 'Failed to turn on the Plex webhook');
  }
});

/** Turn the webhook off. The key is cleared, so Plex's copy of the URL stops working. */
router.delete('/plex-webhook', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await plexWebhookSetupService.disable());
  } catch (error) {
    sendError(res, error, 'Failed to turn off the Plex webhook');
  }
});

/** Is the optional Jackett container running? Never returns its API key. */
router.get('/jackett/bundled', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await detectBundledJackett());
  } catch (error) {
    sendError(res, error, 'Failed to look for the bundled Jackett');
  }
});

/** The NAS Storage page: are the media folders mounted into the container? */
router.get('/storage', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await storageSetupService.getStatus());
  } catch (error) {
    sendError(res, error, 'Failed to read storage settings');
  }
});

/** Check folders without saving them. */
router.post('/storage/check', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ checks: await storageSetupService.check(req.body ?? {}) });
  } catch (error) {
    sendError(res, error, 'Failed to check the storage folders');
  }
});

router.post('/storage', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Send the storage settings as a JSON object' });
  }
  try {
    res.json(await storageSetupService.save(body));
  } catch (error) {
    sendError(res, error, 'Failed to save storage settings');
  }
});

router.get('/email', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await setupService.getEmail());
  } catch (error) {
    sendError(res, error, 'Failed to read email settings');
  }
});

router.post('/email', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Send the email settings as a JSON object' });
  }
  try {
    res.json(await setupService.saveEmail(body));
  } catch (error) {
    sendError(res, error, 'Failed to save email settings');
  }
});

/** Checks the saved settings against the provider. Sends nothing. */
router.post('/email/test', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(await setupService.testEmail());
  } catch (error) {
    sendError(res, error, 'Failed to test email');
  }
});

/**
 * iOS push through the Drovie push relay (PLX-240). `available` is false when
 * the server has its own Apple key, in which case the wizard skips the step.
 */
router.get('/push-relay', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ available: apnsService.isRelayAvailable(), enabled: apnsService.getMode() === 'relay' });
  } catch (error) {
    sendError(res, error, 'Failed to read the push relay setting');
  }
});

router.post('/push-relay', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const { enabled } = req.body ?? {};
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be true or false' });
  }
  try {
    await apnsService.setRelayEnabled(enabled);
    res.json({ available: apnsService.isRelayAvailable(), enabled: apnsService.getMode() === 'relay' });
  } catch (error) {
    sendError(res, error, 'Failed to save the push relay setting');
  }
});

/** The owner skipped an optional step: remind them in Settings until it's set up. */
router.post('/skip', ...ownerOnly, async (req: AuthenticatedRequest, res: Response) => {
  const { step } = req.body ?? {};
  if (!isSkippableStep(step)) {
    return res.status(400).json({ error: 'step must be appUrl, email, downloads or integrations' });
  }
  try {
    await addReminder(step);
    res.json({ ok: true });
  } catch (error) {
    sendError(res, error, 'Failed to record the skipped step');
  }
});

router.post('/complete', ...ownerOnly, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    await setupService.complete();
    res.json({ completed: true });
  } catch (error) {
    sendError(res, error, 'Failed to complete setup');
  }
});

export default router;
