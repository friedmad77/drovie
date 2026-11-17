import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../authentication/AuthContext';
import { apiClient } from '../../../shared/utils/apiClient';
import { X } from '../../../shared/components/ui/icons';
import { sectionPath } from '../../settings/config/categories';

/** `GET /api/plex-sync/first-run` (PLX-355). */
export interface FirstSyncStatus {
  enabled: boolean;
  syncing: boolean;
  progress: { phase: 'movies' | 'shows'; done: number; total: number } | null;
  completed: boolean;
  lastRunAt: string | null;
  lastRunHadErrors: boolean;
  movies: number;
  shows: number;
}

const POLL_MS = 3000;

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * Admin-only Home card for the first Plex library sync (PLX-355). Drovie reads
 * the whole library once before it can tell what is already on Plex, which on
 * a big library takes a while; this shows how far it has got, right under
 * "Finish setting up". It polls only until the first full scan finishes, says
 * so once, and then stays away for good: a library that was already synced
 * when Home loaded never shows the card at all.
 */
export const FirstSyncCard: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = !!user?.isAdmin;
  const [status, setStatus] = useState<FirstSyncStatus | null>(null);
  // Set when the card first saw the sync unfinished, so "done" is only shown
  // to someone who watched it happen.
  const sawIncomplete = useRef(false);
  const [dismissed, setDismissed] = useState(false);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await apiClient.get<FirstSyncStatus>('/api/plex-sync/first-run', { cache: false });
      if (!next.completed) sawIncomplete.current = true;
      setStatus(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const next = await load();
      if (cancelled) return;
      // Stop once the first scan is done; keep trying through a failed request.
      if (next?.completed) return;
      timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [isAdmin, load]);

  const startNow = () => {
    setStarting(true);
    // The request lasts as long as the sync; progress comes from polling.
    apiClient.post('/api/plex-sync/sync').catch(() => { /* the poll shows the outcome */ });
    setTimeout(() => { setStarting(false); void load(); }, 1000);
  };

  if (!isAdmin || !status || dismissed) return null;
  if (status.completed && !sawIncomplete.current) return null;

  const plexPath = sectionPath('connections', 'plex');
  const done = status.completed;
  const { progress } = status;
  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null;

  let title: string;
  let detail: React.ReactNode;
  if (done) {
    title = 'Your Plex library is ready';
    detail = `${plural(status.movies, 'movie', 'movies')} and ${plural(status.shows, 'show', 'shows')}. Drovie now knows what you already have.`;
  } else if (status.syncing) {
    title = 'Reading your Plex library';
    detail = progress && progress.total > 0
      ? `${progress.phase === 'movies' ? 'Movies' : 'TV shows'}: ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`
      : 'Getting started…';
  } else if (!status.enabled) {
    title = 'Plex library sync is off';
    detail = (
      <>
        Drovie can&apos;t tell what&apos;s already on Plex until it reads your library.{' '}
        <Link to={plexPath} className="text-plex-orange underline">Turn it on in Settings</Link>.
      </>
    );
  } else {
    title = 'Your Plex library hasn’t been read yet';
    detail = status.lastRunHadErrors
      ? 'The last attempt hit errors. Check the Plex connection in Settings, then try again.'
      : 'Until it is, Drovie can’t tell what’s already on Plex.';
  }

  return (
    <section
      data-testid="first-sync-card"
      aria-labelledby="first-sync-title"
      className={`mr-4 sm:mr-6 lg:mr-8 rounded-xl border px-4 py-3 ${
        done ? 'border-green-600/40 bg-green-900/10' : 'border-white/10 bg-white/5'
      }`}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 id="first-sync-title" className="text-sm font-semibold text-white">{title}</h2>
          <p className="text-sm text-gray-400">{detail}</p>
        </div>
        {done ? (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss"
            title="Dismiss"
            className="p-1 text-gray-500 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        ) : !status.syncing && status.enabled ? (
          <button
            type="button"
            onClick={startNow}
            disabled={starting}
            className="rounded-lg bg-plex-orange px-3 py-1.5 text-sm font-semibold text-black hover:bg-plex-orange/90 disabled:opacity-60 shrink-0"
          >
            {starting ? 'Starting…' : status.lastRunHadErrors ? 'Try again' : 'Start now'}
          </button>
        ) : null}
      </div>
      {status.syncing && (
        <div
          className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-label="Library sync progress"
          aria-valuemin={0}
          aria-valuemax={100}
          {...(pct !== null ? { 'aria-valuenow': pct } : {})}
        >
          <div
            className={`h-full rounded-full bg-plex-orange transition-all duration-500 ${pct === null ? 'w-1/3 animate-pulse' : ''}`}
            style={pct !== null ? { width: `${pct}%` } : undefined}
          />
        </div>
      )}
    </section>
  );
};

FirstSyncCard.displayName = 'FirstSyncCard';
