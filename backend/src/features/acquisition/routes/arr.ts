import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import settingsService from '../../admin/services/settingsService';
import { createServiceLogger } from '../../../utils/logger';
import { ArrClient, ArrError, isArrApp, normalizeArrUrl } from '../arr/arrClient';
import { radarrQueueMonitor } from '../radarrQueueMonitor';
import { sonarrQueueMonitor } from '../sonarrQueueMonitor';

const logger = createServiceLogger('ArrRoutes');

/** What the settings page shows for a masked secret; never a real key. */
const MASKED_VALUE = '••••••••';

function pick(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed !== MASKED_VALUE ? trimmed : undefined;
}

/** Events after which the queue or a file has changed, per app. */
const POLL_EVENTS: Record<'radarr' | 'sonarr', Set<string>> = {
  radarr: new Set(['Grab', 'Download', 'MovieFileDelete', 'MovieFileDeleteForUpgrade', 'ManualInteractionRequired', 'MovieDelete']),
  sonarr: new Set(['Grab', 'Download', 'EpisodeFileDelete', 'EpisodeFileDeleteForUpgrade', 'ManualInteractionRequired', 'SeriesDelete']),
};

interface Pollable { pollSoon(): void }

/** The key Radarr sends back to Drovie: a header, the `apikey` query parameter, or the webhook password. */
function webhookKey(req: Request): string {
  const header = req.get('x-api-key');
  if (header) return header.trim();
  const query = req.query.apikey;
  if (typeof query === 'string' && query) return query.trim();
  const auth = req.get('authorization');
  if (auth?.startsWith('Basic ')) {
    const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    if (colon >= 0) return decoded.slice(colon + 1).trim();
  }
  return '';
}

function sameSecret(a: string, b: string): boolean {
  const left = crypto.createHash('sha256').update(a).digest();
  const right = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

export function createArrRouter(
  makeClient: (app: 'radarr' | 'sonarr', url: string, apiKey: string) => ArrClient =
    (app, url, apiKey) => new ArrClient(app, { url, apiKey }),
  monitors: Record<'radarr' | 'sonarr', Pollable> = { radarr: radarrQueueMonitor, sonarr: sonarrQueueMonitor },
): Router {
  const router = Router();

  /**
   * POST /api/arr/:app/test (admin only)
   *
   * Connects to Radarr or Sonarr and returns what the settings page needs to
   * fill its pickers. The body may carry `url` and `apiKey` the admin has
   * typed but not saved yet; anything missing falls back to the saved value,
   * so the page can also call this with an empty body on load.
   */
  router.post('/:app/test', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const { app } = req.params;
    if (!isArrApp(app)) {
      return res.status(404).json({ error: 'Unknown app. Use radarr or sonarr.' });
    }

    try {
      const saved = await settingsService.getArrConfig(app);
      const url = pick(req.body?.url) ?? saved.url ?? '';
      const apiKey = pick(req.body?.apiKey) ?? saved.apiKey ?? '';

      const client = makeClient(app, url, apiKey);
      const status = await client.getSystemStatus();
      const [qualityProfiles, rootFolders, tags] = await Promise.all([
        client.getQualityProfiles(),
        client.getRootFolders(),
        client.getTags(),
      ]);

      return res.json({
        success: true,
        app,
        url: normalizeArrUrl(url),
        appName: status.appName,
        version: status.version,
        qualityProfiles,
        rootFolders,
        tags,
      });
    } catch (error) {
      if (error instanceof ArrError) {
        // An admin-facing message about their own server, not a Drovie fault.
        return res.status(400).json({ success: false, error: error.message, kind: error.kind });
      }
      logger.error(`${app} connection test failed:`, error);
      return res.status(500).json({ success: false, error: 'The connection test failed unexpectedly.' });
    }
  });

  /**
   * POST /api/arr/:app/webhook (radarr or sonarr)
   *
   * Radarr or Sonarr → Settings → Connect → Webhook points here so Drovie
   * looks at the queue as soon as something is grabbed or imported, instead
   * of on its next poll. Optional: polling alone gets there within a minute.
   * The app proves who it is with its own API key (the one saved in Drovie),
   * sent as an `X-Api-Key` header, an `apikey` query parameter, or the
   * webhook password.
   */
  router.post('/:app/webhook', async (req: Request, res: Response) => {
    const { app } = req.params;
    if (!isArrApp(app)) {
      return res.status(404).json({ error: 'Unknown app. Use radarr or sonarr.' });
    }
    const name = app === 'radarr' ? 'Radarr' : 'Sonarr';
    try {
      const saved = await settingsService.getArrConfig(app);
      const key = webhookKey(req);
      if (!saved.apiKey || !key || !sameSecret(key, saved.apiKey)) {
        return res.status(401).json({ error: `Send ${name}'s API key with the webhook.` });
      }
      const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType : '';
      if (POLL_EVENTS[app].has(eventType)) {
        logger.debug(`${name} webhook: ${eventType}; checking the queue now`);
        monitors[app].pollSoon();
      }
      return res.json({ ok: true });
    } catch (error) {
      logger.error(`${name} webhook failed:`, error);
      return res.status(500).json({ error: 'The webhook failed unexpectedly.' });
    }
  });

  return router;
}

export default createArrRouter();
