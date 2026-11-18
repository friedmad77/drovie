import { Router, type Response } from 'express';
import { authenticateToken, requireAdmin, type AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import { serverVersion } from './version';
import * as updates from '../services/updateService';

/**
 * Settings › System › Updates (PLX-367, PLX-371). Admin only.
 *
 *   GET  /api/updates          running build, the saved channel/pin, who applies it, the last check
 *   POST /api/updates/check    check GitHub now (at most once a minute)
 *   PUT  /api/updates/desired  { channel: 'stable'|'beta'|'nightly'|'edge'|null, pin: string|null }
 *   GET  /api/updates/desired  just the target, for whatever applies it
 *
 * Saving a channel or pin changes nothing in this process. Production's deploy
 * job or a self-hoster's updater reads it; see updateService.ts.
 */

const logger = createServiceLogger('UpdatesRoute');
const router = Router();
router.use(authenticateToken, requireAdmin);

async function overview() {
  const [desired, enabled] = await Promise.all([updates.getDesired(), updates.isCheckEnabled()]);
  return {
    current: serverVersion(),
    desired,
    appliedBy: updates.appliedBy(),
    checkEnabled: enabled,
    repo: updates.releasesRepo(),
    check: enabled ? updates.cachedCheck() : null,
  };
}

router.get('/', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await overview());
  } catch (err) {
    logger.error('Could not read update settings', err);
    res.status(500).json({ error: 'Could not read update settings' });
  }
});

router.post('/check', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    if (!(await updates.isCheckEnabled())) {
      return res.status(409).json({ error: 'Update checks are turned off.' });
    }
    await updates.refresh(updates.MANUAL_CHECK_MIN_MS);
    res.json(await overview());
  } catch (err) {
    logger.error('Update check failed', err);
    res.status(500).json({ error: 'Update check failed' });
  }
});

router.get('/desired', async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await updates.getDesired());
  } catch (err) {
    logger.error('Could not read the desired version', err);
    res.status(500).json({ error: 'Could not read the desired version' });
  }
});

router.put('/desired', async (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as { channel?: unknown; pin?: unknown };
  const channel = body.channel === null || body.channel === undefined || body.channel === '' ? null : body.channel;
  if (channel !== null && !updates.isValidChannel(channel)) {
    return res.status(400).json({ error: 'Channel must be stable, beta, nightly or edge.' });
  }
  let pin: string | null = null;
  if (typeof body.pin === 'string' && body.pin.trim()) {
    const checked = updates.validatePin(body.pin);
    if (!checked.ok) return res.status(400).json({ error: checked.error });
    pin = checked.pin;
    // The database refuses an image older than its newest migration (PLX-366),
    // so a known-older release would only ever fail and roll back.
    const known = updates.cachedCheck()?.releases.find((r) => r.version === pin);
    if (known?.older) {
      return res.status(409).json({
        error: `${pin} is older than the version this server runs. Its database has migrations ${pin} doesn't know, so it would refuse to start.`,
      });
    }
  } else if (body.pin !== undefined && body.pin !== null && body.pin !== '') {
    return res.status(400).json({ error: 'Pin must be a string or null.' });
  }

  try {
    const before = await updates.getDesired();
    const desired = await updates.saveDesired({ channel, pin });
    logger.info(`Desired version changed by ${req.user?.username ?? 'an admin'}: ${before.target ?? 'none'} → ${desired.target ?? 'none'}`);
    if (before.effectiveChannel !== desired.effectiveChannel) {
      updates.resetCache();
      void updates.refresh().catch(() => { /* logged in refresh */ });
    }
    res.json(await overview());
  } catch (err) {
    logger.error('Could not save the desired version', err);
    res.status(500).json({ error: 'Could not save the desired version' });
  }
});

export default router;
