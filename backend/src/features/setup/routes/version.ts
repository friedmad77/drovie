import { Router } from 'express';
import { releaseChannel } from '../services/releaseChannel';
import { cachedCheck } from '../services/updateService';

/**
 * GET /api/version (PLX-224): which Drovie this server is and what it can do.
 *
 * Public, so a client can check a server before signing in. Self-hosted
 * servers update on their owners' schedule, so native clients must not assume
 * the newest API: they gate features on `features` rather than on `version`.
 *
 * `features` lists what this build's code supports, not what the owner has
 * set up (that's /api/capabilities, which needs a sign-in). Names are only
 * ever added; a removed feature is dropped from the list.
 */

export const SERVER_FEATURES = [
  // Per-media-type "Download with" (radarr | sonarr | putio | none), and the
  // approval queue: requests can start `pending` until an admin approves.
  'download-providers',
  // Radarr / Sonarr as download clients.
  'radarr',
  'sonarr',
  // transfer:progress events with `provider` ("putio" | "radarr" | "sonarr")
  // and a nullable `transferId`; `providerProgress` on episode requests.
  'arr-progress',
  // put.io final-mile stages (library_download, library_copy, plex_scan).
  'processor-stages',
  // put.io auto-pick: `auto_picked_*` on requests.
  'putio-auto-pick',
  // GET /api/capabilities.
  'capabilities',
] as const;

/** Bumped only for a breaking change to the client contract in docs/API.md. */
export const API_VERSION = 1;

export { RELEASE_CHANNELS, releaseChannel, type ReleaseChannel } from '../services/releaseChannel';

/**
 * `latest` / `updateAvailable` (PLX-367) come from the last cached update check
 * and never trigger one: this route is public. Null / false until a check has
 * run, when checks are off, and on a dev build.
 */
export function serverVersion() {
  const check = cachedCheck();
  return {
    name: 'Drovie',
    // Set at image build: "0.2.0" for a release, "edge" or "nightly" for main (PLX-382), "dev" otherwise.
    version: process.env.APP_VERSION?.trim() || 'dev',
    channel: releaseChannel(),
    commit: process.env.GIT_SHA?.trim() || null,
    apiVersion: API_VERSION,
    features: [...SERVER_FEATURES],
    latest: check?.latest?.version ?? null,
    updateAvailable: check?.updateAvailable ?? false,
  };
}

const router = Router();

router.get('/', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(serverVersion());
});

export default router;
