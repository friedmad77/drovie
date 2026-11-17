import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '../../../shared/utils/apiClient';
import { useAuth } from '../../authentication/AuthContext';
import { useServerEvents, type TransferProgressEvent } from '../../../shared/contexts/ServerEventsContext';
import { arrStageFromQueueState, type ArrStage } from '../../../shared/utils/transferCardProgress';
import { showReadySources, type ReadySources } from '../../../shared/utils/readySources';

/**
 * DownloadingEpisodesContext
 *
 * Provides a SINGLE shared SSE subscription and state for downloading TV episodes.
 * This prevents the memory leak that occurred when useDownloadingEpisodes hook
 * was called from multiple component instances.
 *
 * Architecture:
 * - Provider: Manages ONE SSE subscription and polling for entire app
 * - Consumer Hook: Components read from shared state (no subscriptions)
 *
 * Related: PLX-160 - Fix SSE memory leak
 */

// Interface for raw episode data from API
interface RawEpisodeData {
  id: string;
  tvshow: {
    id: number;
    name: string;
  };
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string;
  status: string;
  requestedBy: string;
  requestedAt: string;
  torrent_count?: number | null;
  torrent_health_score?: number | null;
  putioTransferId: number;
  putioTransferStatus: string;
  putioTransferProgress: number;
  putioTransferCompletionProgress: number | string | null;
  putioTransferSpeed: number;
  putioTransferEta: number | null;
  putioTransferAddedAt: string;
  putioTransferCompletedAt: string | null;
  putioTransferIsStalled?: boolean;
  putioTransferStalledSince?: number | null;
  putioTransferPlexMissing?: boolean;
  acquisitionProvider?: 'putio' | 'sonarr' | null;
  /** Sonarr's download of this episode; null unless Sonarr has started on it. */
  providerProgress?: {
    status: string;
    progress: number;
    speed: number;
    eta: number | null;
    sizeBytes: number | null;
    sizeLeftBytes: number | null;
  } | null;
}

interface DownloadingEpisode {
  id: number;
  tmdbId: number;
  showTitle: string;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string;
  overview: string | null;
  status: string;
  requestedAt: string;
  requesterName: string;
  /** Which client is downloading it; put.io when the server doesn't say. */
  provider: 'putio' | 'sonarr';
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
    // Final-mile fields. These arrive ONLY over SSE — `GET /api/tv-requests/
    // episodes` derives no stage (it isn't persisted), so they are undefined on
    // first paint and stay undefined against a backend with no processor. Every
    // consumer must treat absence as "render exactly what we rendered before
    // this feature existed".
    // Sonarr rows carry an Arr stage instead, derived from Sonarr's queue
    // state on every REST row and SSE tick (see arrStageFromQueueState).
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
  DownloadingEpisode['putioTransfer'],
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
    // WHOLE stored putioTransfer (prevEpisodes[i].putioTransfer), which structurally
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

/** A Sonarr-handled episode from the REST response, shaped like a put.io row. */
const sonarrRow = (episode: RawEpisodeData): DownloadingEpisode => {
  const sonarr = episode.providerProgress ?? null;
  return {
    id: parseInt(episode.id),
    provider: 'sonarr',
    tmdbId: episode.tvshow.id,
    showTitle: episode.tvshow.name,
    seasonNumber: episode.seasonNumber,
    episodeNumber: episode.episodeNumber,
    episodeTitle: episode.episodeTitle || `Episode ${episode.episodeNumber}`,
    overview: null,
    status: episode.status,
    requestedAt: episode.requestedAt.toString(),
    requesterName: episode.requestedBy,
    putioTransfer: {
      id: 0,
      status: sonarr?.status ?? '',
      progress: sonarr?.progress ?? 0,
      completionProgress: null,
      speed: sonarr?.speed ?? 0,
      eta: sonarr?.eta ?? null,
      addedAt: episode.requestedAt.toString(),
      completedAt: null,
      isStalled: false,
      stalledSince: null,
      plexMissing: false,
      ...EMPTY_FINAL_MILE,
      stage: arrStageFromQueueState(sonarr?.status),
    },
  };
};

interface DownloadingEpisodesContextType {
  downloadingEpisodes: DownloadingEpisode[];
  downloadingCount: number;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  forceRefresh: () => Promise<void>;
  /**
   * Sources for the current user's wanted episodes of a show (or one season of it),
   * or null when none has a source. Drives the Ready pill on TV cards and the season
   * page, the same rule as Home and Requests (PLX-356). Comes from the episode list
   * this provider already polls, so cards add no fetches of their own.
   */
  getShowReadySources: (showTmdbId: number, seasonNumber?: number) => ReadySources | null;
}

/** The slice of an episode row the Ready rule reads. */
type ReadyEpisodeRow = Pick<RawEpisodeData, 'status' | 'requestedBy' | 'seasonNumber' | 'torrent_count' | 'torrent_health_score'> & {
  tvshow: { id: number };
};

const DownloadingEpisodesContext = createContext<DownloadingEpisodesContextType | undefined>(undefined);

export const DownloadingEpisodesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { subscribe } = useServerEvents();
  const [downloadingEpisodes, setDownloadingEpisodes] = useState<DownloadingEpisode[]>([]);
  const [readyEpisodes, setReadyEpisodes] = useState<ReadyEpisodeRow[]>([]);
  const readyKeyRef = useRef('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pollingIntervalRef = useRef<number | null>(null);
  const refreshTimeoutRef = useRef<number | null>(null);
  const isRefreshingRef = useRef<boolean>(false);
  // Ref to hold latest fetchDownloadingEpisodes function - avoids stale closure in SSE handler
  const fetchRef = useRef<(() => Promise<void>) | null>(null);

  const fetchDownloadingEpisodes = useCallback(async () => {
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
          console.warn('[DownloadingEpisodesContext] Failed to sync Put.io transfers:', syncError);
          // Continue with fetching even if sync fails
        }
      }

      // Fetch episodes from the API directly
      const token = localStorage.getItem('authToken');
      if (!token) {
        setDownloadingEpisodes([]);
        return;
      }

      const response = await fetch('/api/tv-requests/episodes', {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const episodes = await response.json();

      // Wanted episodes with a source, kept only when the set changes so the 5s poll
      // does not re-render every TV card.
      const ready: ReadyEpisodeRow[] = (episodes as RawEpisodeData[])
        .filter(e => e.status === 'wanted' && (e.torrent_count ?? 0) > 0)
        .map(e => ({
          tvshow: { id: e.tvshow.id },
          seasonNumber: e.seasonNumber,
          status: e.status,
          requestedBy: e.requestedBy,
          torrent_count: e.torrent_count,
          torrent_health_score: e.torrent_health_score,
        }));
      const readyKey = JSON.stringify(ready);
      if (readyKey !== readyKeyRef.current) {
        readyKeyRef.current = readyKey;
        setReadyEpisodes(ready);
      }

      // Filter for downloading episodes
      // Only include episodes that are:
      // 1. Currently acquiring (status='acquiring')
      // 2. Have an active transfer (IN_QUEUE, DOWNLOADING, WAITING, etc.)
      //
      // IMPORTANT: Do NOT include SEEDING or COMPLETED episodes - they are complete downloads
      // that are just seeding the torrent. The spinner should only show for
      // episodes that are actively downloading, not ones waiting for Plex to scan.
      const downloadingEpisodes = episodes
        .filter((episode: RawEpisodeData) => {
          // Sonarr downloads have no put.io transfer; they show while acquiring.
          if (episode.acquisitionProvider === 'sonarr') return episode.status === 'acquiring';
          if (!episode.putioTransferId) return false;

          // Show if status is acquiring (actively downloading)
          if (episode.status === 'acquiring') {
            return true;
          }

          // Show if transfer is in an active state (handles edge cases with timing)
          // IN_QUEUE: transfer just added, waiting to start
          // DOWNLOADING: actively downloading
          // WAITING: waiting for other transfers
          const activeTransferStatuses = ['IN_QUEUE', 'DOWNLOADING', 'WAITING'];
          if (activeTransferStatuses.includes(episode.putioTransferStatus)) {
            return true;
          }

          return false;
        })
        .map((episode: RawEpisodeData) => episode.acquisitionProvider === 'sonarr' ? sonarrRow(episode) : ({
          id: parseInt(episode.id),
          provider: 'putio' as const,
          tmdbId: episode.tvshow.id,
          showTitle: episode.tvshow.name,
          seasonNumber: episode.seasonNumber,
          episodeNumber: episode.episodeNumber,
          episodeTitle: episode.episodeTitle || `Episode ${episode.episodeNumber}`,
          overview: null, // Episodes don't have overview in the response
          status: episode.status,
          requestedAt: episode.requestedAt.toString(),
          requesterName: episode.requestedBy,
          putioTransfer: {
            id: episode.putioTransferId || 0,
            status: episode.putioTransferStatus || '',
            progress: typeof episode.putioTransferProgress === 'string'
              ? parseFloat(episode.putioTransferProgress)
              : (episode.putioTransferProgress || 0),
            completionProgress: episode.putioTransferCompletionProgress == null
              ? null
              : (typeof episode.putioTransferCompletionProgress === 'string'
                  ? parseFloat(episode.putioTransferCompletionProgress)
                  : episode.putioTransferCompletionProgress),
            speed: episode.putioTransferSpeed || 0,
            eta: episode.putioTransferEta || null,
            addedAt: episode.putioTransferAddedAt || episode.requestedAt.toString(),
            completedAt: episode.putioTransferCompletedAt || null,
            // Read live stall state from the REST response — the backend
            // overlays transferStateTracker.getActiveSnapshots() onto the
            // DB rows so a page refresh preserves the amber stalled state.
            isStalled: episode.putioTransferIsStalled ?? false,
            stalledSince: episode.putioTransferStalledSince ?? null,
            plexMissing: episode.putioTransferPlexMissing ?? false,
            // The REST endpoint never carries the final mile — see the
            // interface comment. Seeded empty and then filled in below from
            // whatever SSE has already told us.
            ...EMPTY_FINAL_MILE
          }
        }));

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
      setDownloadingEpisodes(prev => {
        // Sonarr rows have no transfer id and get their stage from the
        // response itself, so only put.io rows carry anything forward.
        const carryByTransferId = new Map(
          prev.filter(e => e.provider !== 'sonarr').map(e => [e.putioTransfer.id, {
            stage: e.putioTransfer.stage,
            localProgress: e.putioTransfer.localProgress,
            localSpeed: e.putioTransfer.localSpeed,
            localEta: e.putioTransfer.localEta,
            localBytesDone: e.putioTransfer.localBytesDone,
            localSizeBytes: e.putioTransfer.localSizeBytes,
            processorStale: e.putioTransfer.processorStale,
          }])
        );
        return (downloadingEpisodes as DownloadingEpisode[]).map(ep => {
          if (ep.provider === 'sonarr') return ep;
          const carried = carryByTransferId.get(ep.putioTransfer.id);
          return carried ? { ...ep, putioTransfer: { ...ep.putioTransfer, ...carried } } : ep;
        });
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch downloading episodes';
      setError(errorMessage);
      console.error('[DownloadingEpisodesContext] Error fetching downloading episodes:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Keep ref updated with latest fetch function (avoids stale closure in SSE handler)
  useEffect(() => {
    fetchRef.current = fetchDownloadingEpisodes;
  }, [fetchDownloadingEpisodes]);

  // Initial fetch - only runs once when user becomes available
  useEffect(() => {
    if (user) {
      fetchDownloadingEpisodes();
    }
  }, [user, fetchDownloadingEpisodes]);

  // Set up SSE subscription and polling (runs once on mount)
  useEffect(() => {
    // Listen for global refresh events
    const handleGlobalRefresh = () => {
      // Use ref to get latest function (avoids stale closure)
      fetchRef.current?.();
    };

    window.addEventListener('refreshDownloadingEpisodes', handleGlobalRefresh);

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
      // Update the specific episode's progress in real-time
      setDownloadingEpisodes(prevEpisodes => {
        // Check if this event is for one of our episodes
        const targetEpisodeIndex = prevEpisodes.findIndex(episode => episode.id === parseInt(data.requestId));

        if (targetEpisodeIndex === -1) {
          // Transfer event for an episode not in our list
          // Schedule refresh OUTSIDE of state updater (side effects shouldn't be in updaters)
          // Use queueMicrotask to schedule after state update completes
          queueMicrotask(scheduleRefresh);
          return prevEpisodes;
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
        const existing = prevEpisodes[targetEpisodeIndex].putioTransfer;
        const incomingIsStalled = data.isStalled ?? false;
        const incomingStalledSince = data.stalledSince ?? null;
        const finalMile = data.provider === 'sonarr'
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

        if (unchanged) return prevEpisodes;

        // Create new array with updated episode to ensure React detects the change
        const newEpisodes = [...prevEpisodes];
        const targetEpisode = newEpisodes[targetEpisodeIndex];

        newEpisodes[targetEpisodeIndex] = {
          ...targetEpisode,
          putioTransfer: {
            ...targetEpisode.putioTransfer,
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

        return newEpisodes;
      });
    };

    const unsubscribeProgress = subscribe<TransferProgressEvent>('transfer:progress', applyTransferUpdate);
    const unsubscribeStalled = subscribe<TransferProgressEvent>('transfer:stalled', applyTransferUpdate);
    const unsubscribeResumed = subscribe<TransferProgressEvent>('transfer:resumed', applyTransferUpdate);

    // Poll every 5 seconds to catch download progress
    // SSE handles real-time updates, but polling provides backup for missed events
    pollingIntervalRef.current = window.setInterval(fetchDownloadingEpisodes, 5000);

    return () => {
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
      }
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }
      window.removeEventListener('refreshDownloadingEpisodes', handleGlobalRefresh);
      unsubscribeProgress();
      unsubscribeStalled();
      unsubscribeResumed();
    };
    // subscribe is stable (useCallback with empty deps)
    // fetchDownloadingEpisodes should not cause re-subscriptions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]);

  const forceRefresh = useCallback(async () => {
    setLoading(true);
    await fetchDownloadingEpisodes();
  }, [fetchDownloadingEpisodes]);

  const username = user?.username;
  const getShowReadySources = useCallback((showTmdbId: number, seasonNumber?: number) => {
    const rows = seasonNumber === undefined
      ? readyEpisodes
      : readyEpisodes.filter(e => e.seasonNumber === seasonNumber);
    return showReadySources('wanted', showTmdbId, rows, username);
  }, [readyEpisodes, username]);

  const contextValue = React.useMemo(() => ({
    downloadingEpisodes,
    downloadingCount: downloadingEpisodes.length,
    loading,
    error,
    refetch: fetchDownloadingEpisodes,
    forceRefresh,
    getShowReadySources
  }), [downloadingEpisodes, loading, error, fetchDownloadingEpisodes, forceRefresh, getShowReadySources]);

  return (
    <DownloadingEpisodesContext.Provider value={contextValue}>
      {children}
    </DownloadingEpisodesContext.Provider>
  );
};

/**
 * Hook to access downloading episodes from shared context
 *
 * This hook now simply reads from shared state instead of creating
 * its own SSE subscription. Safe to use in multiple component instances.
 *
 * Usage:
 *   const { downloadingEpisodes, loading } = useDownloadingEpisodes();
 */
export const useDownloadingEpisodes = () => {
  const context = useContext(DownloadingEpisodesContext);
  if (context === undefined) {
    throw new Error('useDownloadingEpisodes must be used within a DownloadingEpisodesProvider');
  }
  return context;
};

const NO_READY_SOURCES = () => null;

/**
 * The Ready lookup on its own. Unlike useDownloadingEpisodes it does not throw
 * outside the provider (it answers "not ready"), so a card rendered without the
 * provider, as in isolated tests, still renders.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const useShowReadySources = (): DownloadingEpisodesContextType['getShowReadySources'] =>
  useContext(DownloadingEpisodesContext)?.getShowReadySources ?? NO_READY_SOURCES;

// Global function to broadcast refresh events to the context
export const broadcastDownloadingEpisodesRefresh = () => {
  window.dispatchEvent(new CustomEvent('refreshDownloadingEpisodes'));
};
