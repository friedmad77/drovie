import { promises as fs } from 'fs';
import axios from 'axios';
import { createServiceLogger } from '../../../utils/logger';
import settingsService from './settingsService';
import nasStorageService from './nasStorageService';
import configHelper from '../../../shared/utils/configHelper';
import plexService from '../../plex/services/plexService';
import { tmdbGet } from '../../../shared/tmdb/tmdbClient';
import { ArrClient, ArrError, ArrApp, ARR_APP_NAMES } from '../../acquisition/arr/arrClient';
import { processorStatusService } from '../../external-services/services/processorStatusService';
import { normalizeStatusdUrl } from '../../external-services/services/processorStatusClient';
import pushNotificationService from '../../external-services/services/pushNotificationService';
import apnsService, { type ApnsHealth } from '../../external-services/services/apnsService';
import emailService from './emailService';
import { onHealthChecksStale } from './healthCheckSignals';
import { detectBundledJackett } from '../../setup/services/bundledJackettService';

const logger = createServiceLogger('HealthChecks');

/**
 * Timed health checks for the admin Home card and Status page (PLX-295).
 *
 * Each check answers one question an admin would otherwise discover by a
 * request quietly going nowhere. `off` means the thing isn't used here, so it
 * is never a problem; only `problem` reaches Home.
 */
export type HealthCheckId = 'plex' | 'tmdb' | 'radarr' | 'sonarr' | 'putio' | 'jackett' | 'downloader' | 'mediaShare' | 'disk' | 'push';
export type HealthState = 'ok' | 'problem' | 'off';

export interface HealthCheckResult {
  id: HealthCheckId;
  label: string;
  state: HealthState;
  /** One plain sentence: what is wrong and what it stops, or what is fine. */
  message: string;
  /** Settings page that fixes it, relative to the app (e.g. /settings/connections/plex). */
  fixPath: string | null;
  checkedAt: string;
}

export interface HealthReport {
  checkedAt: string | null;
  checks: HealthCheckResult[];
}

export const HEALTH_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 30 * 1000;
/** A stalled SMB share blocks a stat in the kernel; give up waiting rather than hang the report. */
const FILESYSTEM_TIMEOUT_MS = 5000;
/** Below either of these the disk check reports a problem. */
const LOW_DISK_FRACTION = 0.05;
const LOW_DISK_BYTES = 100 * 1024 ** 3;

const LABELS: Record<HealthCheckId, string> = {
  plex: 'Plex',
  tmdb: 'TMDB',
  radarr: 'Radarr',
  sonarr: 'Sonarr',
  putio: 'put.io',
  jackett: 'Jackett',
  downloader: 'Drovie Downloader',
  mediaShare: 'Media folders',
  disk: 'Disk space',
  push: 'Push notifications',
};

const FIX_PATHS: Record<HealthCheckId, string> = {
  plex: '/settings/connections/plex',
  tmdb: '/settings/connections/metadata',
  radarr: '/settings/downloads/download_client',
  sonarr: '/settings/downloads/download_client',
  putio: '/settings/downloads/download_client',
  jackett: '/settings/downloads/indexer',
  downloader: '/settings/downloads/download_client',
  mediaShare: '/settings/system/storage',
  disk: '/settings/system/storage',
  push: '/settings/notifications/push',
};

type Outcome = { state: HealthState; message: string };
type CheckFn = () => Promise<Outcome>;

const ok = (message: string): Outcome => ({ state: 'ok', message });
const problem = (message: string): Outcome => ({ state: 'problem', message });
const off = (message: string): Outcome => ({ state: 'off', message });

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

function formatGB(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  return gb >= 1024 ? `${(gb / 1024).toFixed(1)} TB` : `${Math.round(gb)} GB`;
}

async function checkPlex(): Promise<Outcome> {
  const config = await plexService.getPlexConfig();
  if (!config.serverUrl || !config.token) {
    return problem('Plex isn\'t connected, so Drovie can\'t tell what\'s already in your library.');
  }
  return (await plexService.testConnection())
    ? ok('Connected.')
    : problem('Drovie can\'t reach your Plex server, so new arrivals won\'t be marked ready to watch.');
}

async function checkTmdb(): Promise<Outcome> {
  const apiKey = await configHelper.getTmdbApiKey();
  if (!apiKey) return problem('No TMDB key, so search and title details don\'t work.');
  try {
    await tmdbGet('/configuration', { params: { api_key: apiKey }, timeout: 10000 });
    return ok('Connected.');
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status === 401) return problem('TMDB rejected the API key, so search and title details don\'t work.');
    if (status === 429) return ok('Connected (TMDB is rate limiting right now).');
    return problem('Drovie can\'t reach TMDB, so search and title details don\'t work.');
  }
}

function arrCheck(app: ArrApp): CheckFn {
  const contentType = app === 'radarr' ? 'movie' : 'episode';
  const name = ARR_APP_NAMES[app];
  return async () => {
    if ((await settingsService.getDownloadProvider(contentType)) !== app) {
      return off(`Not used. ${app === 'radarr' ? 'Movies' : 'TV'} don't download with ${name}.`);
    }
    const config = await settingsService.getArrConfig(app);
    try {
      const client = new ArrClient(app, { url: config.url ?? '', apiKey: config.apiKey ?? '' });
      const status = await client.getSystemStatus();
      return ok(`Connected to ${name} ${status.version}.`);
    } catch (error) {
      const detail = error instanceof ArrError ? ` ${error.message}` : '';
      return problem(`Drovie can't reach ${name}, so approved requests aren't sent to it.${detail}`);
    }
  };
}

async function putioInUse(): Promise<boolean> {
  const [movies, tv] = await Promise.all([
    settingsService.getDownloadProvider('movie'),
    settingsService.getDownloadProvider('episode'),
  ]);
  return movies === 'putio' || tv === 'putio';
}

async function checkPutio(): Promise<Outcome> {
  if (!(await putioInUse())) return off('Not used. Nothing downloads with put.io.');
  return (await settingsService.isPutioConfigured())
    ? ok('Connected.')
    : problem('put.io is chosen for downloads but has no sign-in, so nothing downloads.');
}

const JACKETT_TIMEOUT_MS = 10000;

/**
 * Configured indexers from Jackett's Torznab `t=indexers`, which accepts the
 * API key even when an admin password guards the rest of the API. 'rejected'
 * for a bad key; null when the answer isn't Torznab.
 */
async function torznabIndexerCount(
  get: (path: string) => Promise<Response>,
  key: string,
): Promise<number | 'rejected' | null> {
  let response: Response;
  try {
    response = await get(`/api/v2.0/indexers/all/results/torznab/api?t=indexers&configured=true&apikey=${key}`);
  } catch {
    return null;
  }
  if (response.status === 401 || response.status === 403) return 'rejected';
  const body = await response.text().catch(() => '');
  // Torznab reports errors in the body; 100 is "invalid API key".
  if (/<error\b[^>]*code="10[01]"/.test(body)) return 'rejected';
  if (!response.ok || !/<indexers\b/.test(body)) return null;
  return (body.match(/<indexer\b/g) ?? []).length;
}

/**
 * put.io has no search of its own: Drovie finds releases for it through
 * Jackett. So Jackett only matters when something downloads with put.io.
 */
export async function checkJackett(): Promise<Outcome> {
  if (!(await putioInUse())) return off('Not used. Radarr and Sonarr search with their own indexers.');
  const config = await settingsService.getJackettConfig();
  if (!config.url || !config.apiKey) {
    const bundled = await detectBundledJackett();
    return problem(bundled.found
      ? 'Jackett is running but Drovie isn\'t connected to it, so put.io requests find no releases.'
      : 'Jackett isn\'t set up, so put.io requests find no releases.');
  }
  if (!config.enabled) return problem('Torrent search is turned off, so put.io requests find no releases.');
  const base = config.url.replace(/\/+$/, '');
  const key = encodeURIComponent(config.apiKey);
  const get = (path: string) => withTimeout(fetch(`${base}${path}`, { redirect: 'manual' }), JACKETT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await get(`/api/v2.0/indexers?configured=true&apikey=${key}`);
  } catch {
    return problem(`Drovie can't reach Jackett at ${base}, so put.io requests find no releases.`);
  }
  if (response.status === 401 || response.status === 403) {
    return problem('Jackett rejected the API key, so put.io requests find no releases.');
  }
  let count: number;
  if (response.status >= 300 && response.status < 400) {
    // With an admin password set, Jackett sends the JSON indexer list to its
    // login page and only the Torznab API (what searches use) takes the key.
    // Ask that instead.
    const torznab = await torznabIndexerCount(get, key);
    if (torznab === 'rejected') return problem('Jackett rejected the API key, so put.io requests find no releases.');
    if (torznab === null) return problem(`Something at ${base} answered, but it isn't Jackett.`);
    count = torznab;
  } else {
    if (!response.ok) return problem(`Jackett answered with an error (HTTP ${response.status}), so put.io requests find no releases.`);
    let indexers: unknown;
    try {
      indexers = await response.json();
    } catch {
      return problem(`Something at ${base} answered, but it isn't Jackett.`);
    }
    if (!Array.isArray(indexers)) return problem(`Something at ${base} answered, but it isn't Jackett.`);
    count = indexers.filter(i => (i as { configured?: unknown })?.configured !== false).length;
  }
  if (count === 0) return problem('Jackett has no indexers yet, so put.io requests find no releases. Add one in Jackett.');
  return ok(`Connected, ${count} indexer${count === 1 ? '' : 's'}.`);
}

export async function checkDownloader(): Promise<Outcome> {
  if (!(await putioInUse())) return off('Not used. Nothing downloads with put.io.');
  if ((await settingsService.getSetting('processor_status_enabled'))?.value === 'false') {
    return off('Turned off in settings.');
  }
  // Ask the downloader now rather than trust the poller's last reading
  // (PLX-377). That reading is up to 30s old while idle, so after a brief
  // host hiccup "Check now" kept showing "isn't answering" while Settings ›
  // Test connection said connected. One request with a 2s timeout, and it
  // never throws.
  await processorStatusService.refreshNow();
  const snapshot = processorStatusService.getSnapshot();
  if (snapshot.reachable) return ok(`Running${snapshot.status?.state ? ` (${snapshot.status.state})` : ''}.`);
  // The downloader is optional. Without an address anyone chose and without
  // ever having answered, Drovie only guessed where it might be: not a problem.
  const saved = (await settingsService.getSetting('processor_status_url'))?.value;
  const configured = !!(normalizeStatusdUrl(saved) || normalizeStatusdUrl(process.env.PUTIO_STATUSD_URL));
  if (!configured && snapshot.status === null) return off('Not set up. Files are marked done when put.io finishes.');
  return problem('Drovie Downloader isn\'t answering, so finished put.io files may not reach your library.');
}

async function mediaPaths(): Promise<string[]> {
  const keys = ['nas_movies_path', 'nas_tv_path'];
  const rows = await Promise.all(keys.map(key => settingsService.getSetting(key)));
  return rows.map(row => row?.value?.trim()).filter((p): p is string => !!p);
}

async function checkMediaShare(): Promise<Outcome> {
  if (!(await nasStorageService.isEnabled())) return off('Storage monitoring is off.');
  const paths = await mediaPaths();
  if (paths.length === 0) return off('No library folders set.');
  for (const path of paths) {
    try {
      // An unmounted share can leave an empty stand-in folder behind (the
      // deploy swaps one in), so an empty library counts as missing.
      const entries = await withTimeout(fs.readdir(path), FILESYSTEM_TIMEOUT_MS);
      if (entries.length === 0) return problem(`${path} is empty. The media share may not be mounted.`);
    } catch (error) {
      const reason = error instanceof Error && error.message === 'timeout' ? 'isn\'t answering' : 'can\'t be read';
      return problem(`${path} ${reason}. The media share may not be mounted.`);
    }
  }
  return ok('Library folders are readable.');
}

async function checkDisk(): Promise<Outcome> {
  if (!(await nasStorageService.isEnabled())) return off('Storage monitoring is off.');
  const snapshot = await nasStorageService.getLatestSnapshot();
  if (!snapshot || !snapshot.lastUpdated) return off('No storage scan yet.');
  const total = Number(snapshot.filesystem.totalBytes);
  const free = Math.max(0, Number(snapshot.filesystem.freeBytes));
  if (total <= 0) return off('Total capacity isn\'t set.');
  const low = free < total * LOW_DISK_FRACTION || free < LOW_DISK_BYTES;
  return low
    ? problem(`Only ${formatGB(free)} free. New downloads may fail when the disk fills.`)
    : ok(`${formatGB(free)} free.`);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * iPhone half of the push check. Reads only what the server already knows
 * (loaded keys, the relay's last answer, device counts): it never contacts
 * Apple or the relay, so a few thousand self-hosted servers don't poll
 * push.drovie.app every five minutes.
 */
export function iosPushOutcome(h: ApnsHealth, now: Date = new Date()): Outcome {
  const keyFailed = 'The server\'s Apple key didn\'t load, so iPhones get no pushes. Check the APNS_* settings and the server log.';
  if (h.mode === 'off') {
    return h.relayAvailable
      ? ok('iPhone push is off. Turn on the Drovie push relay in Settings › Push to reach the iPhone app.')
      : problem(keyFailed);
  }

  if (h.mode === 'direct') {
    if (!h.production && !h.sandbox) return problem(keyFailed);
    if (h.devices.production > 0 && !h.production) {
      return problem(`${plural(h.devices.production, 'App Store or TestFlight iPhone')} get no pushes: the production Apple key didn't load.`);
    }
    if (h.devices.sandbox > 0 && !h.sandbox) {
      return problem(`${plural(h.devices.sandbox, 'Xcode build')} get no pushes: the sandbox Apple key didn't load.`);
    }
    return ok(`iPhone pushes go straight to Apple (${plural(h.devices.total, 'iPhone')} registered).`);
  }

  const host = (h.relay?.url ?? 'the push relay').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const last = h.relay?.lastAttempt;
  if (last && !last.ok) {
    if (last.status === 403 || last.error === 'install_disabled') {
      return problem(`${host} has switched this server off, so iPhones get no pushes. That only happens to a server that sent far more pushes than normal.`);
    }
    if (last.error === 'daily_cap_reached') {
      if (last.at.toISOString().slice(0, 10) === now.toISOString().slice(0, 10)) {
        return problem(`This server used up today's iPhone push limit on ${host}. iPhone pushes resume tomorrow.`);
      }
    } else if (last.status === 0 || last.status >= 500) {
      return problem(`Drovie can't reach ${host}, so iPhones aren't getting pushes. The in-app inbox still works.`);
    } else {
      return problem(`${host} refused the last iPhone push (${last.error ?? `HTTP ${last.status}`}).`);
    }
  }
  if (!h.relay?.registered) {
    return ok(`iPhone push through ${host} is on. The server registers with it the first time it sends to an iPhone.`);
  }
  return ok(`iPhone pushes go through ${host}. ${h.encryptedDevices} of ${plural(h.devices.total, 'iPhone')} get full notifications.`);
}

async function checkPush(): Promise<Outcome> {
  const enabled = await settingsService.getSetting('push_notifications_enabled');
  if (enabled?.value !== 'true') return off('Push notifications are turned off.');
  const ios = iosPushOutcome(await apnsService.getHealth());
  if (!pushNotificationService.isReady()) {
    return problem(`Browser push isn't working: its keys didn't load. See the server log.${ios.state === 'problem' ? ` ${ios.message}` : ''}`);
  }
  return ios.state === 'problem' ? ios : ok(`Browser push works. ${ios.message}`);
}

const CHECKS: Array<[HealthCheckId, CheckFn]> = [
  ['plex', checkPlex],
  ['tmdb', checkTmdb],
  ['radarr', arrCheck('radarr')],
  ['sonarr', arrCheck('sonarr')],
  ['putio', checkPutio],
  ['jackett', checkJackett],
  ['downloader', checkDownloader],
  ['mediaShare', checkMediaShare],
  ['disk', checkDisk],
  ['push', checkPush],
];

export type HealthAlert = (alert: { checkId: HealthCheckId; label: string; message: string; recovered: boolean }) => Promise<void>;

/**
 * Inbox and push for every alert. A push alert can't report that push itself
 * is broken, so that one is also emailed to admins when email is set up.
 */
const sendAlert: HealthAlert = async alert => {
  await pushNotificationService.sendAdminHealthNotification(alert);
  if (alert.checkId === 'push') {
    const subject = alert.recovered ? `${alert.label} are working again` : `${alert.label} need attention`;
    await emailService.sendAdminHealthEmail({
      subject,
      text: alert.recovered ? 'Drovie checked and push notifications are working again.' : alert.message,
    });
  }
};

export class HealthCheckService {
  private report: HealthReport = { checkedAt: null, checks: [] };
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<HealthReport> | null = null;
  /** How many runs in a row each check has been a problem. */
  private problemStreak = new Map<HealthCheckId, number>();
  /** Checks admins have been told are broken and not yet told are fixed. */
  private alerted = new Set<HealthCheckId>();
  private baselined = false;
  /** Bumped by markStale(); a run is current only if it started after the last bump. */
  private generation = 0;
  private reportGeneration = -1;
  private runGeneration = -1;

  constructor(
    private readonly checks: Array<[HealthCheckId, CheckFn]> = CHECKS,
    private readonly alert: HealthAlert = sendAlert,
  ) {}

  /**
   * A setting changed, so the report may describe a configuration that's
   * gone (PLX-359): a fresh install saved its TMDB key in setup and Home kept
   * saying "No TMDB key" until the next timed run.
   */
  markStale(): void {
    this.generation += 1;
  }

  isStale(): boolean {
    return this.report.checkedAt === null || this.reportGeneration < this.generation;
  }

  /**
   * The report, re-run first if a setting changed since it was made. A run
   * already going when the change landed doesn't count, so it waits for that
   * one and then runs again.
   */
  async getFreshReport(): Promise<HealthReport> {
    for (let i = 0; i < 2 && this.isStale(); i += 1) {
      if (this.running && this.runGeneration < this.generation) await this.running.catch(() => undefined);
      await this.runNow({ alert: false });
    }
    return this.report;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      void this.runNow();
      this.timer = setInterval(() => void this.runNow(), HEALTH_CHECK_INTERVAL_MS);
      this.timer.unref?.();
    }, FIRST_RUN_DELAY_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  getReport(): HealthReport {
    return this.report;
  }

  /**
   * Runs every check now. Overlapping callers share one run. Only the timed
   * runs alert: their spacing is what makes "two problem runs in a row" mean
   * five minutes, and a page re-checking after each save mid-setup must not
   * page anyone about the thing being set up.
   */
  runNow({ alert = true }: { alert?: boolean } = {}): Promise<HealthReport> {
    if (!this.running) {
      this.running = this.runAll(alert).finally(() => { this.running = null; });
    }
    return this.running;
  }

  private async runAll(alert: boolean): Promise<HealthReport> {
    const generation = this.generation;
    this.runGeneration = generation;
    const results = await Promise.all(this.checks.map(async ([id, check]) => {
      let outcome: Outcome;
      try {
        outcome = await check();
      } catch (error) {
        logger.warn(`Health check ${id} failed to run:`, error);
        outcome = problem('This check couldn\'t run. See the server log.');
      }
      return {
        id,
        label: LABELS[id],
        state: outcome.state,
        message: outcome.message,
        fixPath: outcome.state === 'problem' ? FIX_PATHS[id] : null,
        checkedAt: new Date().toISOString(),
      } satisfies HealthCheckResult;
    }));

    if (alert) await this.alertOnChanges(results);
    this.report = { checkedAt: new Date().toISOString(), checks: results };
    this.reportGeneration = generation;
    return this.report;
  }

  /**
   * Alert on break and on fix. A problem must show in two runs in a row
   * (about 5 minutes) before anyone is told, so a blip never pages an admin.
   * The first run after boot only records a baseline: a restart (every
   * deploy) must not re-send alerts for problems already on Home.
   */
  private async alertOnChanges(results: HealthCheckResult[]): Promise<void> {
    const first = !this.baselined;
    this.baselined = true;
    for (const result of results) {
      if (result.state === 'problem') {
        const streak = (this.problemStreak.get(result.id) ?? 0) + 1;
        this.problemStreak.set(result.id, streak);
        if (first) {
          this.alerted.add(result.id);
          continue;
        }
        if (streak === 1) {
          logger.warn(`${result.label}: ${result.message}`);
        } else if (!this.alerted.has(result.id)) {
          this.alerted.add(result.id);
          await this.alert({ checkId: result.id, label: result.label, message: result.message, recovered: false });
        }
      } else {
        this.problemStreak.delete(result.id);
        if (this.alerted.delete(result.id)) {
          logger.info(`${result.label} is working again.`);
          if (!first) await this.alert({ checkId: result.id, label: result.label, message: result.message, recovered: true });
        }
      }
    }
  }
}

export const healthCheckService = new HealthCheckService();
onHealthChecksStale(() => healthCheckService.markStale());
