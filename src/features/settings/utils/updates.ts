import type { ChannelLatest, ReleaseChannelName, ServerVersionInfo, UpdatesOverview } from '../../../shared/utils/apiTypes';

/** Settings › System › Updates (PLX-367, PLX-371, PLX-382): the pure parts, kept testable. */

export const CHANNELS: { id: ReleaseChannelName; name: string; detail: string; warning?: string }[] = [
  { id: 'stable', name: 'Stable', detail: 'Releases only. Recommended for most servers.' },
  { id: 'beta', name: 'Beta', detail: 'Prereleases as well as releases, so new features arrive a little early.' },
  { id: 'nightly', name: 'Nightly', detail: 'At most one build a day with everything merged to Drovie so far. Can break.' },
  {
    id: 'edge',
    name: 'Edge',
    detail: 'Every change, minutes after it is merged.',
    warning: 'For testing Drovie itself. Expect several updates a day and the occasional broken build.',
  },
];

/** Channels whose builds are commits of Drovie's main branch rather than releases. */
export const isCommitChannel = (id: string | null | undefined): id is 'nightly' | 'edge' => id === 'nightly' || id === 'edge';

export const channelName = (id: string | null | undefined) =>
  CHANNELS.find((c) => c.id === id)?.name ?? (id === 'dev' ? 'Development build' : 'Unknown');

/** "0.8.0", or "nightly (1a2b3c4)" / "edge (1a2b3c4)" for a build of main. */
export function describeBuild(v: ServerVersionInfo): string {
  if (isCommitChannel(v.version)) return v.commit ? `${v.version} (${v.commit.slice(0, 7)})` : v.version;
  return v.version;
}

/**
 * The image tag that pins what is running now: the version for a release,
 * `nightly-<short>` for a nightly, `sha-<short>` for an edge build (PLX-382).
 * Null for a dev build, which has no published image.
 */
export function pinForRunningBuild(v: ServerVersionInfo): string | null {
  if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v.version)) return v.version;
  if (!v.commit || !/^[0-9a-f]{7,40}$/.test(v.commit)) return null;
  if (v.version === 'edge') return `sha-${v.commit.slice(0, 7)}`;
  if (v.version === 'nightly') return `nightly-${v.commit.slice(0, 7)}`;
  return null;
}

/**
 * What is in the running build, on GitHub: the release page for a release, the
 * commit history up to the build for nightly and edge. Null for a dev build or
 * a build with no recorded commit, which have nothing to show.
 */
export function buildNotesUrl(v: ServerVersionInfo, repo: string): string | null {
  if (!repo) return null;
  if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v.version)) return `https://github.com/${repo}/releases/tag/v${v.version}`;
  if (isCommitChannel(v.version) && v.commit && /^[0-9a-f]{7,40}$/.test(v.commit)) return `https://github.com/${repo}/commits/${v.commit}`;
  return null;
}

/** Link text for a build's notes: releases have notes, nightly and edge have a commit list. */
export const notesLabel = (version: string | null | undefined) => (isCommitChannel(version) ? 'Changes' : 'Release notes');

/**
 * The label on a channel option for its newest build (PLX-390): "0.8.1 ·
 * Nov 14, 3:20 PM" for a release, "1a2b3c4 · Nov 18, 8:20 AM" for a nightly or
 * edge build. The year shows only when it isn't this one. Null when the check
 * has no answer for that channel.
 */
export function describeChannelLatest(latest: ChannelLatest | null | undefined, now: Date = new Date()): string | null {
  if (!latest) return null;
  const name = latest.commit ?? latest.version;
  const at = latest.publishedAt ? new Date(latest.publishedAt) : null;
  if (!at || Number.isNaN(at.getTime())) return name;
  const when = at.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(at.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}),
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${name} · ${when}`;
}

export type UpdateState =
  | { kind: 'off' }
  | { kind: 'dev' }
  | { kind: 'unchecked' }
  | { kind: 'error'; message: string }
  | { kind: 'available'; latest: string }
  | { kind: 'current' };

export function updateState(o: UpdatesOverview): UpdateState {
  if (!o.checkEnabled) return { kind: 'off' };
  if (!o.desired.effectiveChannel) return { kind: 'dev' };
  const c = o.check;
  if (!c || !c.checkedAt) return { kind: 'unchecked' };
  if (c.error && !c.latest) return { kind: 'error', message: c.error };
  if (c.updateAvailable && c.latest) {
    const latest = isCommitChannel(c.latest.version)
      ? `${c.behindBy ?? 'New'} ${c.behindBy === 1 ? 'change' : 'changes'} on ${c.latest.version}`
      : `Drovie ${c.latest.version}`;
    return { kind: 'available', latest };
  }
  return { kind: 'current' };
}

/**
 * The running image differs from what the admin asked for: a deploy (or the
 * admin, by hand) still has to catch up. Compares tags, so a pin to a version
 * that is the running one reads as applied.
 */
export function pendingSwitch(o: UpdatesOverview): string | null {
  const { desired, current } = o;
  if (!desired.target) return null;
  if (desired.pin) {
    return desired.pin === pinForRunningBuild(current) ? null : desired.pin;
  }
  return desired.effectiveChannel && desired.effectiveChannel !== current.channel ? desired.effectiveChannel : null;
}

/** Pull the image `DROVIE_VERSION` names and restart on it. */
export const PULL_COMMAND = 'docker compose pull && docker compose up -d';

/** What a self-hoster runs to apply `target` (docker-compose.yml reads DROVIE_VERSION). */
export function composeCommands(target: string): string {
  return [
    '# In the folder with docker-compose.yml, set this in .env:',
    `DROVIE_VERSION=${target}`,
    '',
    '# then pull and restart:',
    PULL_COMMAND,
  ].join('\n');
}
