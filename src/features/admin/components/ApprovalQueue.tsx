import React, { useMemo, useState } from 'react';
import { Check, X, Loader2 } from '../../../shared/components/ui/icons';
import { Button } from '../../../shared/components/ui/Button';
import { RejectRequestModal } from '../../../shared/components/modals/RejectRequestModal';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useAuth } from '../../authentication/AuthContext';
import apiClient from '../../../shared/utils/apiClient';
import { getPosterUrl } from '../../../shared/utils/posterUtils';
import { MovieRequest } from '../../../shared/utils/apiTypes';

/**
 * Movie requests waiting for an admin (PLX-220). They only exist while
 * "Download with" for movies is Radarr: approving sends the movie to Radarr,
 * declining rejects the request with a reason the requester sees.
 *
 * Renders nothing for non-admins or when the queue is empty.
 */
export const ApprovalQueue: React.FC = () => {
  const { user } = useAuth();
  const { requests, fetchRequests, updateRequestStatus } = useRequests();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [declining, setDeclining] = useState<MovieRequest | null>(null);
  const [isDeclining, setIsDeclining] = useState(false);

  const pending = useMemo(
    () => requests
      .filter(r => r.status === 'pending')
      .sort((a, b) => new Date(a.requestedAt).getTime() - new Date(b.requestedAt).getTime()),
    [requests],
  );

  if (!user?.isAdmin || pending.length === 0) return null;

  const approve = async (request: MovieRequest) => {
    setBusyId(request.id);
    setErrors(prev => ({ ...prev, [request.id]: '' }));
    try {
      await apiClient.approveMovieRequest(request.id);
      await fetchRequests();
    } catch (err) {
      setErrors(prev => ({
        ...prev,
        [request.id]: err instanceof Error ? err.message : 'Radarr could not add the movie.',
      }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-labelledby="approval-queue-title" data-testid="approval-queue">
      <h2 id="approval-queue-title" className="text-xl font-semibold text-white mb-1">
        Waiting for approval ({pending.length})
      </h2>
      <p className="text-sm text-gray-400 mb-4">Approving sends the movie to Radarr.</p>
      <ul className="space-y-3">
        {pending.map(request => {
          const movie = request.movie;
          const year = (movie?.release_date || request.release_date || '').slice(0, 4);
          const busy = busyId === request.id;
          return (
            <li
              key={request.id}
              className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-3 p-3 rounded-lg bg-plex-gray/40 border border-plex-gray-light"
            >
              <img
                src={getPosterUrl(movie?.poster_path ?? null)}
                alt=""
                className="w-12 h-18 rounded object-cover flex-shrink-0"
                style={{ height: '4.5rem' }}
              />
              <div className="min-w-0 flex-1">
                <p className="text-white font-medium truncate">
                  {movie?.title ?? 'Untitled'}{year && <span className="text-gray-400 font-normal"> ({year})</span>}
                </p>
                <p className="text-xs text-gray-400">
                  Requested by {request.requestedBy}
                  {request.requestedAt && ` · ${new Date(request.requestedAt).toLocaleDateString()}`}
                </p>
                {request.notes && <p className="text-xs text-gray-300 mt-1 line-clamp-2">{request.notes}</p>}
                {errors[request.id] && (
                  <p role="alert" className="text-xs text-red-300 mt-1">{errors[request.id]}</p>
                )}
              </div>
              <div className="flex items-center gap-2 flex-shrink-0 w-full sm:w-auto justify-end">
                <Button
                  size="sm"
                  onClick={() => approve(request)}
                  disabled={busy}
                  aria-label={`Approve ${movie?.title ?? 'request'}`}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span className="ml-1">Approve</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDeclining(request)}
                  disabled={busy}
                  aria-label={`Decline ${movie?.title ?? 'request'}`}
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
            await updateRequestStatus(declining.id, 'rejected', reason);
            setDeclining(null);
          } finally {
            setIsDeclining(false);
          }
        }}
        movieTitle={declining?.movie?.title ?? ''}
        isRejecting={isDeclining}
      />
    </section>
  );
};

ApprovalQueue.displayName = 'ApprovalQueue';
