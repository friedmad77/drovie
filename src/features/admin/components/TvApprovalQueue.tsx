import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, X, Loader2 } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { RejectRequestModal } from '../../../shared/components/modals/RejectRequestModal';
import { useAuth } from '../../authentication/AuthContext';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import apiClient from '../../../shared/utils/apiClient';
import { getPosterUrl } from '../../../shared/utils/posterUtils';
import type { TVEpisodeRequest } from '../../../shared/types';
import { describeEpisodes } from '../utils/describeEpisodes';

/** One show's pending episodes from one requester. */
interface PendingShowGroup {
  key: string;
  title: string;
  posterPath: string | null;
  requestedBy: string;
  requestedAt: string;
  episodes: TVEpisodeRequest[];
}

/**
 * Episode requests waiting for an admin (PLX-221). They only exist while
 * "Download with" for TV is Sonarr: approving sends the show's requested
 * episodes to Sonarr, declining rejects them with a reason the requester sees.
 *
 * Renders nothing for non-admins or when nothing is waiting.
 */
export const TvApprovalQueue: React.FC = () => {
  const { user } = useAuth();
  const { subscribe } = useServerEvents();
  const [episodes, setEpisodes] = useState<TVEpisodeRequest[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [declining, setDeclining] = useState<PendingShowGroup | null>(null);
  const [isDeclining, setIsDeclining] = useState(false);

  const isAdmin = user?.isAdmin === true;

  const load = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setEpisodes(await apiClient.getTVEpisodeRequests());
    } catch {
      // The rest of the page still works; the queue just stays as it was.
    }
  }, [isAdmin]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => subscribe('request:changed', () => { void load(); }), [subscribe, load]);

  const groups = useMemo<PendingShowGroup[]>(() => {
    const map = new Map<string, PendingShowGroup>();
    for (const e of episodes) {
      if (e.status !== 'pending') continue;
      const key = `${e.tvshow?.id}-${e.requestedBy}`;
      const group = map.get(key) ?? {
        key,
        title: e.tvshow?.name ?? 'Untitled show',
        posterPath: e.tvshow?.poster_path ?? null,
        requestedBy: e.requestedBy,
        requestedAt: String(e.requestedAt),
        episodes: [],
      };
      group.episodes.push(e);
      if (new Date(e.requestedAt).getTime() < new Date(group.requestedAt).getTime()) group.requestedAt = String(e.requestedAt);
      map.set(key, group);
    }
    return [...map.values()].sort((a, b) => new Date(a.requestedAt).getTime() - new Date(b.requestedAt).getTime());
  }, [episodes]);

  if (!isAdmin || groups.length === 0) return null;

  const approve = async (group: PendingShowGroup) => {
    setBusyKey(group.key);
    setErrors(prev => ({ ...prev, [group.key]: '' }));
    try {
      const { shows } = await apiClient.approveEpisodeRequests(group.episodes.map(e => e.id));
      const failed = shows.find(s => s.error);
      if (failed) setErrors(prev => ({ ...prev, [group.key]: failed.error ?? '' }));
      await load();
    } catch (err) {
      setErrors(prev => ({
        ...prev,
        [group.key]: err instanceof Error ? err.message : 'Sonarr could not add the show.',
      }));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section aria-labelledby="tv-approval-queue-title" data-testid="tv-approval-queue">
      <h2 id="tv-approval-queue-title" className="text-xl font-semibold text-white mb-1">
        TV waiting for approval ({groups.length})
      </h2>
      <p className="text-sm text-gray-400 mb-4">Approving sends the requested episodes to Sonarr.</p>
      <ul className="space-y-3">
        {groups.map(group => {
          const busy = busyKey === group.key;
          return (
            <li
              key={group.key}
              className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-3 p-3 rounded-lg bg-plex-gray/40 border border-plex-gray-light"
            >
              <img
                src={getPosterUrl(group.posterPath)}
                alt=""
                className="w-12 rounded object-cover flex-shrink-0"
                style={{ height: '4.5rem' }}
              />
              <div className="min-w-0 flex-1">
                <p className="text-white font-medium truncate">{group.title}</p>
                <p className="text-xs text-gray-300">
                  {describeEpisodes(group.episodes)}
                  <span className="text-gray-400"> · {group.episodes.length} episode{group.episodes.length === 1 ? '' : 's'}</span>
                </p>
                <p className="text-xs text-gray-400">
                  Requested by {group.requestedBy}
                  {group.requestedAt && ` · ${new Date(group.requestedAt).toLocaleDateString()}`}
                </p>
                {errors[group.key] && (
                  <p role="alert" className="text-xs text-red-300 mt-1">{errors[group.key]}</p>
                )}
              </div>
              <div className="flex items-center gap-2 flex-shrink-0 w-full sm:w-auto justify-end">
                <Button size="sm" onClick={() => approve(group)} disabled={busy} aria-label={`Approve ${group.title}`}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span className="ml-1">Approve</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDeclining(group)}
                  disabled={busy}
                  aria-label={`Decline ${group.title}`}
                  className="text-red-300 hover:text-red-200"
                >
                  <X className="h-4 w-4" />
                  <span className="ml-1">Decline</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <RejectRequestModal
        isOpen={declining !== null}
        onClose={() => !isDeclining && setDeclining(null)}
        onConfirm={async (reason: string) => {
          if (!declining) return;
          setIsDeclining(true);
          try {
            await apiClient.declineEpisodeRequests(declining.episodes.map(e => e.id), reason);
            setDeclining(null);
            await load();
          } finally {
            setIsDeclining(false);
          }
        }}
        movieTitle={declining?.title ?? ''}
        isRejecting={isDeclining}
      />
    </section>
  );
};

TvApprovalQueue.displayName = 'TvApprovalQueue';
