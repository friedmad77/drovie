import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '../../../shared/utils/apiClient';
import type { DownloadingMovieResponse, PlexMismatch } from '../../../shared/utils/apiTypes';
import { plexWarningFlags } from '../../../shared/utils/transferStageCaptions';
import { useAuth } from '../../authentication/AuthContext';
import { useServerEvents, type TransferProgressEvent } from '../../../shared/contexts/ServerEventsContext';
import { arrStageFromQueueState, type ArrStage } from '../../../shared/utils/transferCardProgress';

/**
 * DownloadingMoviesContext
 *
 * Provides a SINGLE shared SSE subscription and state for downloading movies.
 * This prevents the memory leak that occurred when useDownloadingMovies hook
 * was called from multiple component instances (e.g., 20+ MovieCards).
 *
 * Architecture:
 * - Provider: Manages ONE SSE subscription and polling for entire app
 * - Consumer Hook: Components read from shared state (no subscriptions)
 *
 * Related: PLX-160 - Fix SSE memory leak
 */

interface DownloadingMovie {
  id: number;
  tmdbId: number;
  title: string;
  year: number;
  posterPath: string | null;
  overview: string | null;
  status: string;
  requestedAt: string;
  requesterName: string;
  /** Which client is downloading it; put.io when the server doesn't say. */
  provider: 'putio' | 'radarr';
  putioTransfer: {
    id: number;
    status: string;
    progress: number;
    completionProgress: number | null;
    speed: number;
    eta: number | null;
    addedAt: string;
    completedAt: string | null;
    isStalled: boolean;
    stalledSince: number | null;
    // put.io finished >= 2h ago and Plex still hasn't indexed it. REST-only
    // (never sent over SSE): the SSE merge spreads the stored transfer, so the
    // REST value survives progress/stalled/resumed ticks. Older backends omit
    // it, which reads as false.
    plexMissing: boolean;
    // Plex indexed the download as a different movie (REST-only, like
    // plexMissing, which it also raises; see plexWarningFlags).
    plexMismatch: PlexMismatch | null;
    // Final-mile fields. These arrive ONLY over SSE — `GET /api/movie-requests/
    // downloading` derives no stage (it isn't persisted), so they are undefined
    // on first paint and stay undefined against a backend with no processor.
    // Every consumer must treat absence as "render exactly what we rendered
    // before this feature existed".
    // Radarr rows carry an Arr stage instead, derived here from Radarr's
    // queue state on every REST row and SSE tick (see arrStageFromQueueState).
    stage: TransferProgressEvent['stage'] | ArrStage;
    localProgress: number | null;
    localSpeed: number | null;
    localEta: number | null;
    localBytesDone: number | null;
    localSizeBytes: number | null;
    processorStale: boolean;
  };
}

/**
 * The final-mile fields travel as ONE group. Several emitters
 * (requests.ts:1466, the bulk-search broadcaster) broadcast `transfer:progress`
 * for the same transferId with no stage at all; taking `data.stage` naively
 * would wipe a known stage back to undefined and flicker the card caption.
 * Absence therefore preserves the previous group rather than clobbering it,
 * and a present stage replaces the whole group so a new stage can never be
 * paired with the previous stage's byte counts.
 */
type FinalMileFields = Pick<
  DownloadingMovie['putioTransfer'],
  'stage' | 'localProgress' | 'localSpeed' | 'localEta' | 'localBytesDone' | 'localSizeBytes' | 'processorStale'
>;

const EMPTY_FINAL_MILE: FinalMileFields = {
  stage: undefined,
  localProgress: null,
  localSpeed: null,
  localEta: null,
  localBytesDone: null,
  localSizeBytes: null,
  processorStale: false,
};

const mergeFinalMile = (data: TransferProgressEvent, previous: FinalMileFields): FinalMileFields =>
  data.stage
    ? {
        stage: data.stage,
        localProgress: data.localProgress ?? null,
        localSpeed: data.localSpeed ?? null,
        localEta: data.localEta ?? null,
        localBytesDone: data.localBytesDone ?? null,
        localSizeBytes: data.localSizeBytes ?? null,
        processorStale: data.processorStale ?? false,
      }
    // ⚠️ MUST pick the seven keys explicitly. `previous` is called with the
    // WHOLE stored putioTransfer (prevMovies[i].putioTransfer), which structurally
    // satisfies FinalMileFields — TypeScript performs no excess-property check
    // on a non-literal, so returning `previous` itself compiles while smuggling
    // status/progress/speed/eta/isStalled through the return value. Spread over
    // the incoming fields at the call site, that froze the card at its previous
    // values on EVERY stage-less event — which is every event on a
    // no-processor deployment (putio.ts:1262-1274 when processorDataAvailable
    // is false, requests.ts, tv-show-requests.ts, bulkSearch.ts, and the SSE
    // connect replay, whose lastEmittedPayload is stored before
    // withProcessorData and is therefore always stage-less). That inverted the
    // deployability guarantee this merge exists to protect.
    : {
        stage: previous.stage,
        localProgress: previous.localProgress,
        localSpeed: previous.localSpeed,
        localEta: previous.localEta,
        localBytesDone: previous.localBytesDone,
        localSizeBytes: previous.localSizeBytes,
        processorStale: previous.processorStale,
      };

interface DownloadingMoviesContextType {
  downloadingMovies: DownloadingMovie[];
  downloadingCount: number;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  forceRefresh: () => Promise<void>;
}

const DownloadingMoviesContext = createContext<DownloadingMoviesContextType | undefined>(undefined);

export const DownloadingMoviesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { subscribe } = useServerEvents();
  const [downloadingMovies, setDownloadingMovies] = useState<DownloadingMovie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pollingIntervalRef = useRef<number | null>(null);
  const refreshTimeoutRef = useRef<number | null>(null);
  const isRefreshingRef = useRef<boolean>(false);
  // Ref to hold latest fetchDownloadingMovies function - avoids stale closure in SSE handler
  const fetchRef = useRef<(() => Promise<void>) | null>(null);

  const fetchDownloadingMovies = useCallback(async () => {
    // Don't fetch if user is not authenticated yet
    if (!user) {
      // Silently skip - this is normal during app initialization
      return;
    }

    try {
      setError(null);

      // First, sync transfers to get latest progress from Put.io (admin only)
      if (user.isAdmin) {
        try {
          await apiClient.syncPutioTransfers();
        } catch (syncError) {
          console.warn('[DownloadingMoviesContext] Failed to sync Put.io transfers:', syncError);
          // Continue with fetching even if sync fails
        }
      }

      const requests = await apiClient.getDownloadingMovies();
      const data: DownloadingMovie[] = requests.map((request: DownloadingMovieResponse) => {
        // Ensure progress is a number (may come as string from API)
        const progressValue = request.putioTransfer?.progress
          ? (typeof request.putioTransfer.progress === 'string'
              ? parseFloat(request.putioTransfer.progress)
              : request.putioTransfer.progress)
          : 0;

        const rawCompletionProgress = request.putioTransfer?.completionProgress;
        const completionProgressValue = rawCompletionProgress == null
          ? null
          : (typeof rawCompletionProgress === 'string'
              ? parseFloat(rawCompletionProgress)
              : rawCompletionProgress);

        return {
          id: parseInt(request.id),
          tmdbId: request.tmdbId,
          title: request.title,
          year: request.year || 0,
          posterPath: request.posterPath,
          overview: request.overview || null,
          status: request.status,
          requestedAt: request.requestedAt.toString(),
          requesterName: request.requesterName,
          provider: request.provider === 'radarr' ? 'radarr' : 'putio',
          putioTransfer: {
            id: request.putioTransfer?.id || 0,
            status: request.putioTransfer?.status || '',
            progress: progressValue,
            completionProgress: completionProgressValue,
            speed: request.putioTransfer?.speed || 0,
            eta: request.putioTransfer?.eta || null,
            addedAt: request.putioTransfer?.addedAt || request.requestedAt.toString(),
            completedAt: request.putioTransfer?.completedAt || null,
            // Read live stall state from the REST response — the backend
            // overlays transferStateTracker.getActiveSnapshots() onto the
            // DB rows so a page refresh preserves the amber stalled state.
            isStalled: request.putioTransfer?.isStalled ?? false,
            stalledSince: request.putioTransfer?.stalledSince ?? null,
            // A wrong Plex match also raises plexMissing, so every existing
            // amber warning shows it; the copy reads plexMismatch.
            ...plexWarningFlags(request.putioTransfer),
            // The REST endpoint never carries the final mile — see the
            // interface comment. Seeded empty and then filled in below from
            // whatever SSE has already told us.
            ...EMPTY_FINAL_MILE,
            ...(request.provider === 'radarr'
              ? { stage: arrStageFromQueueState(request.putioTransfer?.status) }
              : {}),
          }
        };
      });
      // Carry the final-mile group forward from prior SSE-driven state: the
      // polling endpoint genuinely cannot supply it (the stage is derived
      // per-tick in the poller and never persisted), so without this the stage
      // caption would blank every 5 seconds.
      //
      // isStalled/stalledSince are deliberately NOT carried. The backend
      // overlays live stall state onto this very response from
      // transferStateTracker.getStallStateByTransferId() (requests.ts) exactly
      // so a client can recover it, so the fetched value is authoritative and
      // ours is not. Carrying it discarded that overlay and pinned a stale
      // amber flag for the rest of the session whenever a client missed a
      // transfer:stalled/transfer:resumed event — only an SSE transition could
      // clear it, and the refetch that would have fixed it was thrown away.
      setDownloadingMovies(prev => {
        // Radarr rows have no transfer id and get their stage from the
        // response itself, so only put.io rows carry anything forward.
        const carryByTransferId = new Map(
          prev.filter(m => m.provider !== 'radarr').map(m => [m.putioTransfer.id, {
            stage: m.putioTransfer.stage,
            localProgress: m.putioTransfer.localProgress,
            localSpeed: m.putioTransfer.localSpeed,
            localEta: m.putioTransfer.localEta,
            localBytesDone: m.putioTransfer.localBytesDone,
            localSizeBytes: m.putioTransfer.localSizeBytes,
            processorStale: m.putioTransfer.processorStale,
          }])
        );
        return data.map(m => {
          if (m.provider === 'radarr') return m;
          const carried = carryByTransferId.get(m.putioTransfer.id);
          return carried ? { ...m, putioTransfer: { ...m.putioTransfer, ...carried } } : m;
        });
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch downloading movies';
      setError(errorMessage);
      console.error('[DownloadingMoviesContext] Error fetching downloading movies:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Keep ref updated with latest fetch function (avoids stale closure in SSE handler)
  useEffect(() => {
    fetchRef.current = fetchDownloadingMovies;
  }, [fetchDownloadingMovies]);

  // Initial fetch - only runs once when user becomes available
  useEffect(() => {
    if (user) {
      fetchDownloadingMovies();
    }
  }, [user, fetchDownloadingMovies]);

  // Set up SSE subscription and polling (runs once on mount)
  useEffect(() => {
    // Listen for global refresh events
    const handleGlobalRefresh = () => {
      // Use ref to get latest function (avoids stale closure)
      fetchRef.current?.();
    };

    window.addEventListener('refreshDownloadingMovies', handleGlobalRefresh);

    // Helper function to schedule a debounced refresh (called outside state updater)
    const scheduleRefresh = () => {
      // Only schedule if NO timeout is pending AND not already refreshing
      if (!refreshTimeoutRef.current && !isRefreshingRef.current) {
        refreshTimeoutRef.current = window.setTimeout(async () => {
          refreshTimeoutRef.current = null;
          isRefreshingRef.current = true;
          try {
            // Use ref to get latest function (avoids stale closure)
            await fetchRef.current?.();
          } finally {
            isRefreshingRef.current = false;
          }
        }, 500);
      }
    };

    // Shared handler for transfer:progress, transfer:stalled, and transfer:resumed events.
    // All three event names carry the same TransferProgressEvent payload shape, so one
    // function handles all of them. isStalled/stalledSince default defensively in case
    // an older backend version omits those fields.
    // IMPORTANT: This creates ONLY ONE subscription per event type for the entire app.
    const applyTransferUpdate = (data: TransferProgressEvent) => {
      // Update the specific movie's progress in real-time
      setDownloadingMovies(prevMovies => {
        // Check if this event is for one of our movies
        const targetMovieIndex = prevMovies.findIndex(movie => movie.id === parseInt(data.requestId));

        if (targetMovieIndex === -1) {
          // Transfer event for a movie not in our list
          // Schedule refresh OUTSIDE of state updater (side effects shouldn't be in updaters)
          queueMicrotask(scheduleRefresh);
          return prevMovies;
        }

        // Ensure progress is a number (may come as string from SSE)
        const progressValue = typeof data.progress === 'string'
          ? parseFloat(data.progress)
          : data.progress;

        const rawCompletion = data.completionProgress;
        const completionProgressValue = rawCompletion == null
          ? null
          : (typeof rawCompletion === 'string'
              ? parseFloat(rawCompletion)
              : rawCompletion);

        // Short-circuit when the incoming payload matches what we already have.
        // Snapshot-on-connect replays and redundant SSE ticks would otherwise
        // allocate a fresh array + object and trigger React re-renders for no
        // visible change. Mirrors the iOS TransferProgressStore guard
        // (PlexDrop/Shared/Networking/TransferProgressStore.swift:222-231).
        const existing = prevMovies[targetMovieIndex].putioTransfer;
        const incomingIsStalled = data.isStalled ?? false;
        const incomingStalledSince = data.stalledSince ?? null;
        const finalMile = data.provider === 'radarr'
          ? { ...EMPTY_FINAL_MILE, stage: arrStageFromQueueState(data.status) }
          : mergeFinalMile(data, existing);
        const unchanged =
          existing.status === data.status &&
          existing.progress === progressValue &&
          (existing.completionProgress ?? null) === (completionProgressValue ?? null) &&
          existing.speed === data.speed &&
          existing.eta === data.eta &&
          existing.isStalled === incomingIsStalled &&
          (existing.stalledSince ?? null) === incomingStalledSince &&
          // The final-mile fields MUST be part of this comparison. A tick that
          // differs only in `stage` (e.g. library_copy → plex_scan, where
          // progress stays pinned at 100 and speed/eta stay 0/null) would
          // otherwise short-circuit here and the caption would never advance.
          existing.stage === finalMile.stage &&
          existing.localProgress === finalMile.localProgress &&
          existing.localSpeed === finalMile.localSpeed &&
          existing.localEta === finalMile.localEta &&
          existing.localBytesDone === finalMile.localBytesDone &&
          existing.localSizeBytes === finalMile.localSizeBytes &&
          existing.processorStale === finalMile.processorStale;

        if (unchanged) return prevMovies;

        // Create new array with updated movie to ensure React detects the change
        const newMovies = [...prevMovies];
        const targetMovie = newMovies[targetMovieIndex];

        newMovies[targetMovieIndex] = {
          ...targetMovie,
          putioTransfer: {
            ...targetMovie.putioTransfer,
            // Final-mile group FIRST, base fields after, so that even if
            // `finalMile` ever widens again it can never overwrite the
            // incoming status/progress/speed/eta/isStalled.
            ...finalMile,
            status: data.status,
            progress: progressValue,
            completionProgress: completionProgressValue,
            speed: data.speed,
            eta: data.eta,
            isStalled: incomingIsStalled,
            stalledSince: incomingStalledSince
          }
        };

        return newMovies;
      });
    };

    const unsubscribeProgress = subscribe<TransferProgressEvent>('transfer:progress', applyTransferUpdate);
    const unsubscribeStalled = subscribe<TransferProgressEvent>('transfer:stalled', applyTransferUpdate);
    const unsubscribeResumed = subscribe<TransferProgressEvent>('transfer:resumed', applyTransferUpdate);

    // Poll every 5 seconds to catch download progress
    // SSE handles real-time updates, but polling provides backup for missed events
    // Increased frequency from 30s to 5s for more responsive UI during active downloads
    pollingIntervalRef.current = window.setInterval(fetchDownloadingMovies, 5000); // 5 seconds

    return () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
      }
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }
      window.removeEventListener('refreshDownloadingMovies', handleGlobalRefresh);
      unsubscribeProgress();
      unsubscribeStalled();
      unsubscribeResumed();
    };
    // subscribe is stable (useCallback with empty deps)
    // fetchDownloadingMovies should not cause re-subscriptions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]);

  const forceRefresh = useCallback(async () => {
    setLoading(true);
    await fetchDownloadingMovies();
  }, [fetchDownloadingMovies]);

  const contextValue = React.useMemo(() => ({
    downloadingMovies,
    downloadingCount: downloadingMovies.length,
    loading,
    error,
    refetch: fetchDownloadingMovies,
    forceRefresh
  }), [downloadingMovies, loading, error, fetchDownloadingMovies, forceRefresh]);

  return (
    <DownloadingMoviesContext.Provider value={contextValue}>
      {children}
    </DownloadingMoviesContext.Provider>
  );
};

/**
 * Hook to access downloading movies from shared context
 *
 * This hook now simply reads from shared state instead of creating
 * its own SSE subscription. Safe to use in multiple component instances.
 *
 * Usage:
 *   const { downloadingMovies, loading } = useDownloadingMovies();
 */
export const useDownloadingMovies = () => {
  const context = useContext(DownloadingMoviesContext);
  if (context === undefined) {
    throw new Error('useDownloadingMovies must be used within a DownloadingMoviesProvider');
  }
  return context;
};

// Global function to broadcast refresh events to the context
export const broadcastDownloadingMoviesRefresh = () => {
  window.dispatchEvent(new CustomEvent('refreshDownloadingMovies'));
};
