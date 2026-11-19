// Release channels from the admin's side (PLX-367, PLX-371).
//
// Two jobs, both read-only as far as the running container is concerned:
//
// 1. "Is there a newer Drovie on my channel?" The server asks GitHub about the
//    drovie repository at most every six hours (an admin can ask sooner) and
//    keeps the answer in memory. Stable and beta compare release tags. Nightly
//    and edge compare this build's commit with the `nightly` and `edge` git
//    tags, which each publish moves to the commit it built (PLX-382, PLX-390),
//    so an install isn't told about merges no image has yet. Until the first
//    edge publish moves its tag, edge compares with main.
// 2. "Which channel or version should this server run?" The admin's choice is
//    stored as two settings, `update_channel` and `update_pin`. Nothing in this
//    process acts on it. Production's deploy job reads it
//    (deployment/scripts/prod-image-plan.sh); a self-hoster runs the commands
//    Settings shows, or an opt-in updater. The app never gets the Docker
//    socket, so a compromised web app cannot replace its own image.
//
// The check is a GET to api.github.com with no identifying data beyond the
// request itself, and `update_check_enabled = false` turns it off entirely.

import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';
import { RELEASE_CHANNELS, releaseChannel, type ReleaseChannel } from './releaseChannel';

const logger = createServiceLogger('UpdateCheck');

export type Channel = (typeof RELEASE_CHANNELS)[number];

export const UPDATE_SETTING_KEYS = {
  enabled: 'update_check_enabled',
  channel: 'update_channel',
  pin: 'update_pin',
} as const;

export const DEFAULT_RELEASES_REPO = 'friedmad77/drovie';
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** An admin's "Check now" is honoured at most this often. */
export const MANUAL_CHECK_MIN_MS = 60 * 1000;
const FIRST_CHECK_DELAY_MS = 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RELEASES = 20;
const MAX_NOTES_CHARS = 20_000;
const MAX_NIGHTLY_COMMITS = 30;

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
/** sha-<short> is an edge build, nightly-<short> a nightly one (PLX-382). */
const SHA_PIN = /^(sha|nightly)-[0-9a-f]{7,40}$/;
/** Channels whose builds are commits of main rather than tagged releases. */
export const COMMIT_CHANNELS: readonly Channel[] = ['nightly', 'edge'];
/** The git ref each commit channel is compared against: the tag its publish moves. */
const COMMIT_CHANNEL_REF: Record<string, string> = { nightly: 'nightly', edge: 'edge' };
/** Edge before its tag exists (published before PLX-390): main, as it used to be. */
const EDGE_FALLBACK_REF = 'main';
const isNotFound = (err: unknown) => err instanceof GitHubError && err.status === 404;
/** Tags that move: pinning one would not pin anything. */
const MOVING_TAGS = new Set(['stable', 'beta', 'nightly', 'latest', 'edge']);

export interface ReleaseInfo {
  version: string;
  name: string;
  prerelease: boolean;
  publishedAt: string | null;
  url: string;
  notes: string;
  /** Older than the running build, so the database would refuse it. Null when unknown. */
  older: boolean | null;
}

export interface NightlyCommit {
  sha: string;
  message: string;
  date: string | null;
}

export interface UpdateCheckResult {
  /** The channel the check was made for, or null when nothing was checked (a dev build). */
  channel: Channel | null;
  checkedAt: string | null;
  error: string | null;
  /** Newest build on `channel`: a version for stable/beta, "nightly"/"edge" plus a commit otherwise. */
  latest: {
    version: string;
    commit: string | null;
    publishedAt: string | null;
    url: string;
    notes: string;
  } | null;
  updateAvailable: boolean;
  /** Releases on `channel`, newest first (stable: releases only; beta: prereleases too). */
  releases: ReleaseInfo[];
  /**
   * Nightly and edge: commits on the channel that this build doesn't have, newest
   * first. (The name predates edge; it covers both.)
   */
  nightlyCommits: NightlyCommit[];
  /** How many commits the channel is ahead of this build (nightly, edge), when known. */
  behindBy: number | null;
  /**
   * The newest build on every channel, whichever one this server follows
   * (PLX-390), so Settings can show what a switch would bring. Null for a
   * channel GitHub couldn't answer for.
   */
  channels: Record<Channel, ChannelLatest | null>;
}

export interface ChannelLatest {
  /** A version for stable/beta; "nightly"/"edge" for a build of main. */
  version: string;
  /** Short commit, for nightly and edge. */
  commit: string | null;
  publishedAt: string | null;
  /**
   * What is in that build: the GitHub release page for stable and beta, the
   * commit history leading up to the build for nightly and edge.
   */
  url: string;
}

const NO_CHANNELS: Record<Channel, ChannelLatest | null> = { stable: null, beta: null, nightly: null, edge: null };

export interface DesiredVersion {
  /** The stored channel choice; null means "the channel this build came from". */
  channel: Channel | null;
  pin: string | null;
  /** The channel actually followed: the choice, else the build's own, else null for a dev build. */
  effectiveChannel: Channel | null;
  /** What a deploy should pull: the pin when set, else the effective channel. */
  target: string | null;
}

// ---------------------------------------------------------------------------
// Version arithmetic

interface Semver { major: number; minor: number; patch: number; pre: string[] }

export function parseSemver(raw: string | null | undefined): Semver | null {
  const m = SEMVER.exec((raw ?? '').trim().replace(/^v/, ''));
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [] };
}

/** Semver precedence: negative when a < b. Null when either isn't a version. */
export function compareVersions(a: string, b: string): number | null {
  const x = parseSemver(a);
  const y = parseSemver(b);
  if (!x || !y) return null;
  for (const k of ['major', 'minor', 'patch'] as const) {
    if (x[k] !== y[k]) return x[k] - y[k];
  }
  // A release outranks any of its prereleases.
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) + (y.pre.length ? 1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn && +p !== +q) return +p - +q;
    if (pn !== qn) return pn ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

export function isValidChannel(value: unknown): value is Channel {
  return typeof value === 'string' && (RELEASE_CHANNELS as readonly string[]).includes(value);
}

/**
 * A pin is an exact image tag: a version (`0.8.1`, `0.9.0-beta.2`), an edge
 * build (`sha-1a2b3c4`) or a nightly (`nightly-1a2b3c4`). Moving tags are
 * refused: pinning `beta` would follow beta.
 */
export function validatePin(raw: string): { ok: true; pin: string } | { ok: false; error: string } {
  const pin = raw.trim().replace(/^v(?=\d)/, '');
  if (MOVING_TAGS.has(pin.toLowerCase())) {
    return { ok: false, error: `"${pin}" is a channel, not a version. Choose it as the channel instead.` };
  }
  if (parseSemver(pin) || SHA_PIN.test(pin)) return { ok: true, pin };
  return { ok: false, error: 'A pin is a version such as 0.8.1 or 0.9.0-beta.2, or a build such as nightly-1a2b3c4 or sha-1a2b3c4.' };
}

// ---------------------------------------------------------------------------
// Settings

async function readSettings(): Promise<Record<string, string>> {
  const keys = Object.values(UPDATE_SETTING_KEYS);
  const result = await pool.query('SELECT key, value FROM settings WHERE key = ANY($1)', [keys]);
  const out: Record<string, string> = {};
  for (const row of result.rows as { key: string; value: string | null }[]) out[row.key] = (row.value ?? '').trim();
  return out;
}

async function writeSetting(key: string, value: string, description: string): Promise<void> {
  await pool.query(
    `INSERT INTO settings (key, value, description, category, is_sensitive)
     VALUES ($1, $2, $3, 'updates', false)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [key, value, description]
  );
}

export function resolveDesired(stored: { channel?: string; pin?: string }, build: ReleaseChannel = releaseChannel()): DesiredVersion {
  const channel = isValidChannel(stored.channel) ? stored.channel : null;
  const pinCheck = stored.pin ? validatePin(stored.pin) : null;
  const pin = pinCheck?.ok ? pinCheck.pin : null;
  const effectiveChannel = channel ?? (build === 'dev' ? null : build);
  return { channel, pin, effectiveChannel, target: pin ?? effectiveChannel };
}

export async function getDesired(): Promise<DesiredVersion> {
  const s = await readSettings();
  return resolveDesired({ channel: s[UPDATE_SETTING_KEYS.channel], pin: s[UPDATE_SETTING_KEYS.pin] });
}

export async function isCheckEnabled(): Promise<boolean> {
  try {
    const s = await readSettings();
    return s[UPDATE_SETTING_KEYS.enabled]?.toLowerCase() !== 'false';
  } catch {
    return true;
  }
}

export async function saveDesired(input: { channel: Channel | null; pin: string | null }): Promise<DesiredVersion> {
  await writeSetting(
    UPDATE_SETTING_KEYS.channel,
    input.channel ?? '',
    'The release channel this server should run (stable, beta, nightly or edge). Empty follows the channel the running image came from.'
  );
  await writeSetting(
    UPDATE_SETTING_KEYS.pin,
    input.pin ?? '',
    'An exact version to stay on instead of following the channel. Empty means follow the channel.'
  );
  return getDesired();
}

/** Who applies a saved channel or pin. Set on the app container by whoever runs it. */
export function appliedBy(env: NodeJS.ProcessEnv = process.env): 'deploy' | 'updater' | null {
  const raw = env.DROVIE_UPDATES_APPLIED_BY?.trim().toLowerCase();
  return raw === 'deploy' || raw === 'updater' ? raw : null;
}

// ---------------------------------------------------------------------------
// GitHub

export function releasesRepo(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.DROVIE_RELEASES_REPO?.trim();
  return raw && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(raw) ? raw : DEFAULT_RELEASES_REPO;
}

class GitHubError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function github<T>(path: string, env: NodeJS.ProcessEnv): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Drovie-update-check',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = env.DROVIE_RELEASES_TOKEN?.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) {
    const repo = releasesRepo(env);
    if (res.status === 404) {
      throw new GitHubError(
        token
          ? `GitHub has no repository ${repo} that this token can read.`
          : `Couldn't read ${repo} on GitHub. It may not be public yet; set DROVIE_RELEASES_TOKEN to check a private repository.`,
        404
      );
    }
    if (res.status === 403 || res.status === 429) {
      throw new GitHubError('GitHub is rate limiting this server. The next check will try again.', res.status);
    }
    if (res.status === 401) throw new GitHubError('GitHub refused DROVIE_RELEASES_TOKEN.', 401);
    throw new GitHubError(`GitHub answered ${res.status}.`, res.status);
  }
  return res.json() as Promise<T>;
}

interface GhRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
}

interface GhCommit {
  sha: string;
  html_url?: string;
  commit: { message: string; committer?: { date?: string } | null; author?: { date?: string } | null };
}

interface GhCompare {
  status: 'ahead' | 'behind' | 'identical' | 'diverged';
  ahead_by: number;
  html_url: string;
  base_commit: GhCommit;
  commits: GhCommit[];
}

const trimNotes = (s: string | null) => {
  const text = (s ?? '').trim();
  return text.length > MAX_NOTES_CHARS ? `${text.slice(0, MAX_NOTES_CHARS)}\n…` : text;
};
const commitDate = (c: GhCommit) => c.commit.committer?.date ?? c.commit.author?.date ?? null;

export interface BuildInfo {
  version: string;
  commit: string | null;
}

export function currentBuild(env: NodeJS.ProcessEnv = process.env): BuildInfo {
  return { version: env.APP_VERSION?.trim() || 'dev', commit: env.GIT_SHA?.trim() || null };
}

/**
 * One check against GitHub. Exported for tests; callers use refresh().
 *
 * Release ordering is by version, not by GitHub's list order, so a backported
 * 0.7.4 published after 0.8.0 never reads as the newest.
 */
export async function checkForUpdates(
  channel: Channel | null,
  build: BuildInfo = currentBuild(),
  env: NodeJS.ProcessEnv = process.env
): Promise<UpdateCheckResult> {
  const empty: UpdateCheckResult = {
    channel, checkedAt: new Date().toISOString(), error: null, latest: null,
    updateAvailable: false, releases: [], nightlyCommits: [], behindBy: null, channels: NO_CHANNELS,
  };
  if (!channel) return empty;
  const repo = releasesRepo(env);

  // Where this build sits: its commit date (to compare with release dates when
  // it isn't a release itself) and, for nightly and edge, what the channel has
  // that it lacks. Stable and beta only need the date, so they compare with main.
  const isCommitChannel = COMMIT_CHANNELS.includes(channel);
  const head = COMMIT_CHANNEL_REF[channel] ?? 'main';
  let compare: GhCompare | null = null;
  if (build.commit && /^[0-9a-f]{7,40}$/.test(build.commit)) {
    try {
      try {
        compare = await github<GhCompare>(`/repos/${repo}/compare/${build.commit}...${head}`, env);
      } catch (err) {
        if (channel !== 'edge' || !isNotFound(err)) throw err;
        compare = await github<GhCompare>(`/repos/${repo}/compare/${build.commit}...${EDGE_FALLBACK_REF}`, env);
      }
    } catch (err) {
      if (err instanceof GitHubError && err.status === 404 && channel === 'nightly') {
        // Either GitHub doesn't know this commit, or no nightly has been published yet.
        throw new GitHubError(`Couldn't compare this build with the nightly tag on ${repo}. If no nightly has been published yet, the first one will fix this.`, 404);
      }
      // A commit GitHub doesn't know (a local build) just means "can't place it".
      if (isCommitChannel || !(err instanceof GitHubError && err.status === 404)) throw err;
    }
  }
  const buildDate = compare ? commitDate(compare.base_commit) : null;
  const currentIsVersion = !!parseSemver(build.version);

  const raw = await github<GhRelease[]>(`/repos/${repo}/releases?per_page=50`, env);
  empty.channels = await latestPerChannel(raw, repo, build, env);
  const releases: ReleaseInfo[] = raw
    .filter((r) => !r.draft && parseSemver(r.tag_name))
    .filter((r) => channel !== 'stable' || !r.prerelease)
    .map((r) => {
      const version = r.tag_name.replace(/^v/, '');
      let older: boolean | null = null;
      if (currentIsVersion) older = (compareVersions(version, build.version) ?? 0) < 0;
      else if (buildDate && r.published_at) older = Date.parse(r.published_at) < Date.parse(buildDate);
      return {
        version,
        name: r.name?.trim() || `Drovie ${version}`,
        prerelease: r.prerelease,
        publishedAt: r.published_at,
        url: r.html_url,
        notes: trimNotes(r.body),
        older,
      };
    })
    .sort((a, b) => compareVersions(b.version, a.version) ?? 0)
    .slice(0, MAX_RELEASES);

  if (isCommitChannel) {
    if (!compare) {
      return { ...empty, releases, error: `This build has no commit recorded, so it cannot be compared with ${channel}.` };
    }
    const commits = [...compare.commits].reverse().slice(0, MAX_NIGHTLY_COMMITS).map((c) => ({
      sha: c.sha.slice(0, 7),
      message: c.commit.message.split('\n')[0].slice(0, 200),
      date: commitDate(c),
    }));
    const tip = compare.commits[compare.commits.length - 1] ?? compare.base_commit;
    const ahead = compare.status === 'ahead' || compare.status === 'diverged' ? compare.ahead_by : 0;
    return {
      ...empty,
      releases,
      nightlyCommits: commits,
      behindBy: ahead,
      updateAvailable: ahead > 0,
      latest: {
        version: channel,
        commit: tip.sha.slice(0, 7),
        publishedAt: commitDate(tip),
        url: ahead > 0 ? compare.html_url : `https://github.com/${repo}/commit/${tip.sha}`,
        notes: commits.map((c) => `• ${c.message}`).join('\n'),
      },
    };
  }

  const newest = releases[0];
  if (!newest) return { ...empty, releases };
  let updateAvailable = false;
  if (currentIsVersion) updateAvailable = (compareVersions(newest.version, build.version) ?? 0) > 0;
  else if (buildDate && newest.publishedAt) updateAvailable = Date.parse(newest.publishedAt) > Date.parse(buildDate);
  return {
    ...empty,
    releases,
    updateAvailable,
    latest: { version: newest.version, commit: null, publishedAt: newest.publishedAt, url: newest.url, notes: newest.notes },
  };
}

/**
 * The newest build on each channel (PLX-390). Stable and beta come from the
 * release list already fetched; nightly and edge are the commits their git
 * tags point at, which each publish moves to what it built (edge falls back to
 * main until its first publish has moved the tag). A
 * commit lookup that fails leaves that channel null rather than failing the
 * check: this is a label on the channel list, not the update answer.
 *
 * A nightly or edge "Changes" link compares the running build with the
 * channel's newest commit, so it lists only what this server doesn't have
 * yet. When the server already runs that commit (prod on edge, almost
 * always), or has no recorded commit (a dev build), that compare would be
 * empty or impossible, so it compares from the newest stable release
 * instead: everything the channel has beyond stable. Only with no stable
 * release at all does it fall back to the plain commit history.
 */
async function latestPerChannel(
  raw: GhRelease[],
  repo: string,
  build: BuildInfo,
  env: NodeJS.ProcessEnv
): Promise<Record<Channel, ChannelLatest | null>> {
  const tagged = raw
    .filter((r) => !r.draft && parseSemver(r.tag_name))
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name) ?? 0);
  const stableTag = tagged.find((r) => !r.prerelease)?.tag_name ?? null;
  const running = build.commit && /^[0-9a-f]{7,40}$/.test(build.commit) ? build.commit : null;
  const changesUrl = (sha: string) => {
    const onIt = running !== null && (sha.startsWith(running) || running.startsWith(sha));
    const base = running && !onIt ? running : stableTag;
    return base ? `https://github.com/${repo}/compare/${base}...${sha}` : `https://github.com/${repo}/commits/${sha}`;
  };
  const asLatest = (r: GhRelease | undefined): ChannelLatest | null =>
    r ? { version: r.tag_name.replace(/^v/, ''), commit: null, publishedAt: r.published_at, url: r.html_url } : null;
  const tip = async (ch: 'nightly' | 'edge'): Promise<ChannelLatest | null> => {
    const lookup = (ref: string) => github<GhCommit>(`/repos/${repo}/commits/${ref}`, env);
    try {
      let c: GhCommit;
      try {
        c = await lookup(COMMIT_CHANNEL_REF[ch]);
      } catch (err) {
        if (ch !== 'edge' || !isNotFound(err)) throw err;
        c = await lookup(EDGE_FALLBACK_REF);
      }
      return { version: ch, commit: c.sha.slice(0, 7), publishedAt: commitDate(c), url: changesUrl(c.sha) };
    } catch {
      return null;
    }
  };
  const [nightly, edge] = await Promise.all([tip('nightly'), tip('edge')]);
  return {
    stable: asLatest(tagged.find((r) => !r.prerelease)),
    beta: asLatest(tagged[0]),
    nightly,
    edge,
  };
}

// ---------------------------------------------------------------------------
// Cache and timer

let cached: UpdateCheckResult | null = null;
let inFlight: Promise<UpdateCheckResult> | null = null;
let lastAttempt = 0;
let timer: NodeJS.Timeout | null = null;

export function cachedCheck(): UpdateCheckResult | null {
  return cached;
}

/**
 * Check now unless a check ran within `minAgeMs`. A failed check keeps the last
 * good release list and records the error beside it.
 */
export async function refresh(minAgeMs = 0): Promise<UpdateCheckResult | null> {
  if (inFlight) return inFlight;
  if (cached && Date.now() - lastAttempt < minAgeMs) return cached;
  if (!(await isCheckEnabled())) { cached = null; return null; }
  lastAttempt = Date.now();
  inFlight = (async () => {
    let channel: Channel | null = null;
    try {
      channel = (await getDesired()).effectiveChannel;
      // A different channel than last time makes the old answer meaningless.
      if (cached && cached.channel !== channel) cached = null;
      cached = await checkForUpdates(channel);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn(`Update check failed: ${message}`);
      cached = {
        ...(cached ?? {
          channel, latest: null, updateAvailable: false, releases: [], nightlyCommits: [], behindBy: null, channels: NO_CHANNELS,
        }),
        channel,
        checkedAt: new Date().toISOString(),
        error: message,
      };
    }
    return cached;
  })().finally(() => { inFlight = null; });
  return inFlight;
}

/** Forget the cached answer (the channel changed, or the check was turned off). */
export function resetCache(): void {
  cached = null;
  lastAttempt = 0;
}

export function start(): void {
  if (timer) return;
  const run = () => { void refresh().catch(() => { /* logged in refresh */ }); };
  setTimeout(run, FIRST_CHECK_DELAY_MS).unref();
  timer = setInterval(run, CHECK_INTERVAL_MS);
  timer.unref();
}

export function stop(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
