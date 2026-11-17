import type { ReleaseChannelName, ServerVersionInfo, UpdatesOverview } from '../../../shared/utils/apiTypes';

/** Settings › System › Updates (PLX-367, PLX-371): the pure parts, kept testable. */

export const CHANNELS: { id: ReleaseChannelName; name: string; detail: string }[] = [
  { id: 'stable', name: 'Stable', detail: 'Releases only. Recommended for most servers.' },
  { id: 'beta', name: 'Beta', detail: 'Prereleases as well as releases, so new features arrive a little early.' },
  { id: 'nightly', name: 'Nightly', detail: 'Every change merged to Drovie, usually within the hour. Can break.' },
];

export const channelName = (id: string | null | undefined) =>
  CHANNELS.find((c) => c.id === id)?.name ?? (id === 'dev' ? 'Development build' : 'Unknown');

/** "0.8.0", or "edge (1a2b3c4)" for a nightly build. */
export function describeBuild(v: ServerVersionInfo): string {
  if (v.version === 'edge') return v.commit ? `edge (${v.commit.slice(0, 7)})` : 'edge';
  return v.version;
}

/**
 * The image tag that pins what is running now: the version for a release,
 * `sha-<short>` for a nightly. Null for a dev build, which has no published image.
 */
export function pinForRunningBuild(v: ServerVersionInfo): string | null {
  if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v.version)) return v.version;
  if (v.version === 'edge' && v.commit && /^[0-9a-f]{7,40}$/.test(v.commit)) return `sha-${v.commit.slice(0, 7)}`;
  return null;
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
    const latest = c.latest.version === 'edge'
      ? `${c.behindBy ?? 'New'} ${c.behindBy === 1 ? 'change' : 'changes'} on nightly`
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

/** What a self-hoster runs to apply `target` (docker-compose.yml reads DROVIE_VERSION). */
export function composeCommands(target: string): string {
  return [
    '# In the folder with docker-compose.yml, set this in .env:',
    `DROVIE_VERSION=${target}`,
    '',
    '# then pull and restart:',
    'docker compose pull && docker compose up -d',
  ].join('\n');
}

/** Home card: show once per version, and never for a pinned server (it chose to stay put). */
export const UPDATE_DISMISS_KEY = 'drovie.update-notice.dismissed';
