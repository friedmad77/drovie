import React, { useEffect, useState, useCallback } from 'react';
import { Card } from '../../../shared/components/ui/Card';

interface ProcessorSnapshot {
  reachable: boolean;
  unreachableReason: string | null;
  snapshotAgeMs: number | null;
  status: {
    state: string;
    paused: { active: boolean; reason: string | null };
    errors_in_log: number;
    schedule: string | null;
    // Present on the daemon payload and passed straight through by
    // GET /api/processor/status. `source_error` is set when the daemon is
    // serving a last-good reading rather than a fresh one — it can be REACHABLE
    // and still untrustworthy, which is its documented behaviour.
    source_error?: string;
    stale_seconds: number;
    mount: { path: string | null; ok: boolean | null };
    disk: { free_bytes: number | null };
    last_run: { at: string | null; outcome: string | null };
    transfers: unknown[];
  } | null;
}

const formatBytes = (bytes: number | null): string => {
  if (bytes == null) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.max(Math.floor(Math.log(bytes) / Math.log(1024)), 0), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
};

interface ProcessorStatusPanelProps {
  /**
   * Inside the Drovie Downloader card: no card or heading of its own, and
   * nothing at all while the Downloader can't be reached, since the card's
   * Connected badge already says so.
   */
  embedded?: boolean;
}

export const ProcessorStatusPanel: React.FC<ProcessorStatusPanelProps> = ({ embedded = false }) => {
  const [snapshot, setSnapshot] = useState<ProcessorSnapshot | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/processor/status', {
        headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` },
      });
      if (res.ok) setSnapshot(await res.json());
    } catch {
      // The panel showing nothing is the correct failure mode here — the
      // daemon being unreachable is surfaced via the API's `reachable` flag,
      // not a thrown error.
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [load]);

  if (!snapshot) return null;

  if (!snapshot.reachable && !snapshot.status) {
    if (embedded) return null;
    const why: Record<string, string> = {
      refused: 'Drovie Downloader is not running, or Drovie cannot reach it.',
      timeout: 'Drovie Downloader did not answer in time.',
      no_reading: 'Drovie Downloader has just started and has no reading yet.',
      bad_response: 'Drovie Downloader sent an answer Drovie could not read.',
    };
    return (
      <Card className="p-6">
        <h3 className="text-lg font-semibold text-white mb-1">Drovie Downloader</h3>
        <p data-testid="processor-unavailable" className="text-sm text-gray-400">
          {why[snapshot.unreachableReason ?? ''] ?? 'Drovie Downloader status is unavailable.'}{' '}
          Downloads are unaffected. Only this progress view is hidden.
        </p>
      </Card>
    );
  }

  const s = snapshot.status!;

  // Gating the banner on `!reachable` alone was wrong: the daemon can be
  // reachable and still serving a stale last-good reading with source_error
  // set, so a stale `mount.ok: true` could outlive a share that had since
  // dropped and still be drawn green with no warning.
  //
  // MUST AGREE WITH THE BACKEND — this constant specifically. It is the
  // daemon-side half of isSnapshotUsable() at
  // backend/src/features/external-services/types/processorStatus.ts:55-59
  // (`source_error === undefined && stale_seconds <= MAX_TRUSTED_STALE_SECONDS`).
  // If the backend value changes, change this with it, or the panel will draw
  // a reading green that the backend has already decided not to trust.
  const MAX_TRUSTED_STALE_SECONDS = 30;

  // A SEPARATE, DIFFERENTLY-MOTIVATED THRESHOLD — not drift from the 30 above,
  // and not something to "fix" into agreement with it. This one bounds the age
  // of OUR OWN cached copy (snapshotAgeMs), which the backend's predicate says
  // nothing about.
  //
  // It has to exceed the sampling period: a staleness bound set EQUAL to the
  // sampling period trips at the top of the healthy range by construction,
  // because the healthy maximum age of a value sampled every 30s IS 30s. The
  // backend arms a 30s timer, awaits the refresh, then re-arms, so this age
  // sawtooths from ~0 to 30_000 + refreshDuration and crosses 30_000 on every
  // healthy cycle — briefly, but for no reason worth alarming anyone about.
  // 2x IDLE_POLL_MS is the conventional margin.
  const MAX_TRUSTED_FETCH_AGE_MS = 60_000;

  // Why this panel is tuned more loosely than the flip's own staleness gate,
  // which is the part worth preserving: THE TWO DECISIONS HAVE ASYMMETRIC
  // COSTS, so being conservative in opposite directions is the design rather
  // than an inconsistency.
  //
  //   State: a stale reading driving the state machine manufactures a false
  //   transfer disappearance -> a premature `landed` -> a premature flip to
  //   `available` -> a wrong "it's ready" notification the user cannot un-see.
  //   That path must distrust aggressively.
  //
  //   Display: this panel's false positive is a cosmetic banner, and its cost
  //   is training admins to ignore banners. Its false negative is a slightly
  //   old readout. Both are cheap, so it buys margin against noise.
  const staleSeconds = s.stale_seconds ?? 0;
  const fetchAgeMs = snapshot.snapshotAgeMs ?? 0;
  const untrustworthy =
    !snapshot.reachable ||
    s.source_error != null ||
    staleSeconds > MAX_TRUSTED_STALE_SECONDS ||
    fetchAgeMs > MAX_TRUSTED_FETCH_AGE_MS;

  const ageSeconds = Math.max(staleSeconds, Math.round(fetchAgeMs / 1000));
  const staleReason = !snapshot.reachable
    ? 'the daemon is not responding'
    : s.source_error != null
      ? `the daemon reported an error refreshing it (${s.source_error})`
      : 'it has not refreshed recently';

  const Wrapper = embedded ? EmbeddedWrapper : CardWrapper;

  return (
    <Wrapper>
      <div className="flex items-center justify-between mb-4">
        {embedded
          ? <h4 className="text-sm font-semibold text-white">Live status</h4>
          : <h3 className="text-lg font-semibold text-white">Drovie Downloader</h3>}
        <span data-testid="processor-state" className="text-xs text-gray-400">{s.paused.active ? 'paused' : s.state}</span>
      </div>
      {untrustworthy && (
        <div className="mb-4 p-3 bg-yellow-900/20 border border-yellow-700/30 rounded-lg">
          <p data-testid="processor-stale-banner" className="text-xs text-yellow-200">
            Showing the last known reading ({ageSeconds}s old) — {staleReason}. Every value
            below may be out of date, including the mount check. Downloads are unaffected.
          </p>
        </div>
      )}
      <dl className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex items-center p-3 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
          <div>
            <dt className="text-sm font-medium text-white">Media mount</dt>
            <dd
              data-testid="processor-mount"
              className={`text-sm ${
                s.mount.ok === true
                  ? 'text-green-300'
                  : s.mount.ok === false
                    ? 'text-red-300'
                    : s.mount.path != null
                      ? 'text-yellow-300'
                      : 'text-gray-400'
              }`}
            >
              {/* mount.ok is boolean | null, and null carries TWO distinct
                  meanings that `mount.path` is what separates:

                    ok === null && path != null  -> the probe could not run
                       (verified live: an unreachable mount binary yields
                       {"path":"/Volumes/MediaLibrary","ok":null}). A fault
                       worth flagging — amber, and keep the path, since knowing
                       WHICH path went unprobed is the useful part.
                    ok === null && path == null  -> MEDIA_MOUNT_POINT is simply
                       unset (verified live: {"path":null,"ok":null}). A normal
                       state for a deployment with no media mount configured, so
                       it gets a muted colour: painting a normal state amber is
                       the same class of mistake as painting null red, just
                       failing in a quieter direction.

                  Collapsing either null into false would report an unconfirmed
                  state as an authoritative negative. Comparisons stay explicit
                  (=== true / === false / === null) — never truthiness, since
                  false and null must not share a branch. */}
              {s.mount.ok === true
                ? 'mounted'
                : s.mount.ok === false
                  ? 'not mounted'
                  : s.mount.path != null
                    ? 'check unavailable'
                    : 'not configured'}
              {s.mount.path ? ` (${s.mount.path})` : ''}
            </dd>
          </div>
        </div>

        <div className="flex items-center p-3 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
          <div>
            <dt className="text-sm font-medium text-white">Free space</dt>
            <dd className="text-sm text-gray-300">{formatBytes(s.disk.free_bytes)}</dd>
          </div>
        </div>

        <div className="flex items-center p-3 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
          <div>
            <dt className="text-sm font-medium text-white">Errors (recent log)</dt>
            <dd
              data-testid="processor-errors"
              className={`text-sm ${s.errors_in_log > 0 ? 'text-yellow-300' : 'text-gray-300'}`}
            >
              {s.errors_in_log}
            </dd>
          </div>
        </div>

        <div className="flex items-center p-3 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
          <div>
            <dt className="text-sm font-medium text-white">Active transfers</dt>
            <dd className="text-sm text-gray-300">{s.transfers.length}</dd>
          </div>
        </div>

        <div className="flex items-center p-3 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
          <div>
            <dt className="text-sm font-medium text-white">Last run</dt>
            <dd className="text-sm text-gray-300">{s.last_run.outcome ?? s.last_run.at ?? '—'}</dd>
          </div>
        </div>

        <div className="flex items-center p-3 bg-plex-gray/50 rounded-lg border border-plex-gray-light">
          <div>
            <dt className="text-sm font-medium text-white">Schedule</dt>
            <dd className="text-sm text-gray-300 font-mono text-xs">{s.schedule ?? '—'}</dd>
          </div>
        </div>
      </dl>
    </Wrapper>
  );
};

const CardWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => <Card className="p-6">{children}</Card>;
const EmbeddedWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="border-t border-plex-gray-light pt-4" data-testid="processor-live-status">{children}</div>
);

ProcessorStatusPanel.displayName = 'ProcessorStatusPanel';

export default ProcessorStatusPanel;
