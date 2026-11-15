/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';

/**
 * Task 12 Part B — the downloading contexts must carry the final-mile `stage`
 * (and its local* companions) from the SSE payload into the state the cards
 * read.
 *
 * Three things are load-bearing here and each is easy to break silently:
 *
 * 1. The `unchanged` short-circuit. Both contexts skip the state update when
 *    the incoming payload matches what is stored. Adding fields to the stored
 *    object WITHOUT adding them to that comparison means a stage-only change
 *    never re-renders — and a test that asserts only on progress would still
 *    pass. See 'a payload differing only in stage still updates state'.
 * 2. Absence must not clobber. Other emitters (requests.ts, the bulk-search
 *    broadcaster) broadcast `transfer:progress` for the same transferId with no
 *    stage; a naive `stage: data.stage` would wipe it and flicker the caption.
 * 3. The 5s REST poll replaces state wholesale and the endpoint never returns a
 *    stage, so the poll must carry the SSE-merged stage forward the same way it
 *    already carries stall state forward.
 */

// --- Mocks (must precede the SUT import) ---

// vi.mock factories are hoisted above module scope, so everything they close
// over has to come from vi.hoisted().
const h = vi.hoisted(() => ({
  getDownloadingMovies: vi.fn(),
  // `user` MUST be a stable reference. Both providers put `user` in the dep
  // array of `fetchDownloadingX`, which is itself in the dep array of the
  // initial-fetch effect — a fresh object literal per render spins an infinite
  // fetch/setState loop that OOMs the worker instead of failing.
  auth: { user: { id: 1, username: 'bob', isAdmin: false }, isAuthenticated: true },
  // Handlers the providers register, so tests can drive SSE directly.
  handlers: {} as Record<string, Array<(data: any) => void>>,
}));

vi.mock('../../../src/shared/utils/apiClient', () => {
  const apiClient = {
    getDownloadingMovies: h.getDownloadingMovies,
    syncPutioTransfers: vi.fn().mockResolvedValue({ status: 'ok', message: '', results: [] }),
  };
  return { default: apiClient, apiClient };
});

vi.mock('../../../src/features/authentication/AuthContext', () => ({
  useAuth: () => h.auth,
}));

vi.mock('../../../src/shared/contexts/ServerEventsContext', () => ({
  useServerEvents: () => ({
    subscribe: (eventType: string, handler: (data: any) => void) => {
      (h.handlers[eventType] ||= []).push(handler);
      return () => {
        h.handlers[eventType] = (h.handlers[eventType] || []).filter((x) => x !== handler);
      };
    },
    isConnected: true,
  }),
}));

const handlers = h.handlers;
const getDownloadingMoviesMock = h.getDownloadingMovies;

import {
  DownloadingMoviesProvider,
  useDownloadingMovies,
} from '../../../src/features/movies/contexts/DownloadingMoviesContext';
import {
  DownloadingEpisodesProvider,
  useDownloadingEpisodes,
} from '../../../src/features/tv-shows/contexts/DownloadingEpisodesContext';

const emit = (eventType: string, data: any) => {
  act(() => {
    (handlers[eventType] || []).forEach((h) => h(data));
  });
};

/** Baseline REST row: the endpoint never returns any stage field. */
const restMovieRow = () => ({
  id: '7',
  tmdbId: 550,
  title: 'Fight Club',
  year: 1999,
  posterPath: '/p.jpg',
  overview: null,
  status: 'acquiring',
  requestedAt: '2026-08-24T00:00:00.000Z',
  requesterName: 'bob',
  putioTransfer: {
    id: 4242,
    status: 'DOWNLOADING',
    progress: 40,
    completionProgress: null,
    speed: 1000,
    eta: 120,
    addedAt: '2026-08-24T00:00:00.000Z',
    completedAt: null,
    isStalled: false,
    stalledSince: null,
  },
});

/** Baseline SSE payload with no stage — what requests.ts and bulk search send. */
const stagelessEvent = (over: Record<string, unknown> = {}) => ({
  requestId: '7',
  title: 'Fight Club',
  transferId: 4242,
  status: 'DOWNLOADING',
  progress: 40,
  completionProgress: null,
  speed: 1000,
  eta: 120,
  isStalled: false,
  stalledSince: null,
  timestamp: 1,
  ...over,
});

// Renders the one movie's stage + progress so assertions read off the DOM,
// which is what proves a re-render actually happened.
const MovieProbe: React.FC = () => {
  const { downloadingMovies } = useDownloadingMovies();
  const m = downloadingMovies[0];
  if (!m) return <div data-testid="empty">empty</div>;
  return (
    <div>
      <span data-testid="stage">{m.putioTransfer.stage ?? 'none'}</span>
      <span data-testid="progress">{m.putioTransfer.progress}</span>
      <span data-testid="status">{m.putioTransfer.status}</span>
      <span data-testid="speed">{m.putioTransfer.speed}</span>
      <span data-testid="eta">{String(m.putioTransfer.eta ?? 'null')}</span>
      <span data-testid="isStalled">{String(m.putioTransfer.isStalled)}</span>
      <span data-testid="localProgress">{String(m.putioTransfer.localProgress ?? 'null')}</span>
      <span data-testid="stale">{String(m.putioTransfer.processorStale)}</span>
    </div>
  );
};

describe('DownloadingMoviesContext — final-mile stage merge', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k];
    getDownloadingMoviesMock.mockReset();
    getDownloadingMoviesMock.mockResolvedValue([restMovieRow()]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const mount = async () => {
    render(
      <DownloadingMoviesProvider>
        <MovieProbe />
      </DownloadingMoviesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('stage')).toBeTruthy());
  };

  it('starts with no stage — the REST endpoint never supplies one', async () => {
    await mount();
    expect(screen.getByTestId('stage').textContent).toBe('none');
  });

  it('merges stage and local* fields off a stage-bearing SSE payload', async () => {
    await mount();
    emit('transfer:progress', stagelessEvent({
      status: 'COMPLETED',
      progress: 100,
      stage: 'library_copy',
      localProgress: 63,
      localSpeed: 5000,
      localEta: 90,
      localBytesDone: 500,
      localSizeBytes: 1000,
      processorStale: false,
    }));
    expect(screen.getByTestId('stage').textContent).toBe('library_copy');
    expect(screen.getByTestId('localProgress').textContent).toBe('63');
  });

  it('preserves a known stage when a stage-less payload for the same transfer arrives after it', async () => {
    await mount();
    emit('transfer:progress', stagelessEvent({
      status: 'COMPLETED', progress: 100, stage: 'library_copy', localProgress: 63,
    }));
    expect(screen.getByTestId('stage').textContent).toBe('library_copy');

    // requests.ts:1466 / the bulk-search broadcaster: same transfer, no stage.
    emit('transfer:progress', stagelessEvent({ status: 'COMPLETED', progress: 100, speed: 0 }));

    expect(screen.getByTestId('stage').textContent).toBe('library_copy');
    expect(screen.getByTestId('localProgress').textContent).toBe('63');
  });

  it('a payload differing ONLY in stage still updates state (the unchanged short-circuit)', async () => {
    await mount();
    const base = {
      status: 'COMPLETED', progress: 100, speed: 0, eta: null,
      localProgress: null, localSpeed: null, localEta: null,
      localBytesDone: null, localSizeBytes: null, processorStale: false,
    };
    emit('transfer:progress', stagelessEvent({ ...base, stage: 'library_download' }));
    expect(screen.getByTestId('stage').textContent).toBe('library_download');

    // Byte-identical apart from `stage`. If the new fields are missing from the
    // `unchanged` comparison this returns prevMovies and the caption is frozen
    // on 'library_download' forever.
    emit('transfer:progress', stagelessEvent({ ...base, stage: 'plex_scan' }));
    expect(screen.getByTestId('stage').textContent).toBe('plex_scan');
  });

  it('a payload differing ONLY in processorStale still updates state', async () => {
    await mount();
    const base = { status: 'COMPLETED', progress: 100, speed: 0, eta: null, stage: 'library_copy' };
    emit('transfer:progress', stagelessEvent({ ...base, processorStale: false }));
    expect(screen.getByTestId('stale').textContent).toBe('false');
    emit('transfer:progress', stagelessEvent({ ...base, processorStale: true }));
    expect(screen.getByTestId('stale').textContent).toBe('true');
  });

  // --- C1 regression ---------------------------------------------------
  // `mergeFinalMile` must return a 7-key object, never the previous
  // putioTransfer by reference. Returning `previous` itself and spreading it
  // LAST re-applied the old status/progress/speed/eta/isStalled over the
  // incoming ones, so on a no-processor deployment — where EVERY event is
  // stage-less — the card rings stopped responding to SSE entirely.
  //
  // Stage-less emitters are the whole degraded path: putio.ts:1262-1274 when
  // processorDataAvailable is false (kill switch off, daemon unreachable,
  // processor never installed), requests.ts, tv-show-requests.ts,
  // bulkSearch.ts, and the SSE connect replay (getActiveSnapshots returns
  // lastEmittedPayload, stored before withProcessorData, so always stage-less).
  it('a stage-less payload still updates progress, status, speed and eta', async () => {
    await mount();
    expect(screen.getByTestId('progress').textContent).toBe('40');
    expect(screen.getByTestId('status').textContent).toBe('DOWNLOADING');

    emit('transfer:progress', stagelessEvent({
      status: 'COMPLETING', progress: 87, speed: 2048, eta: 30,
    }));

    expect(screen.getByTestId('progress').textContent).toBe('87');
    expect(screen.getByTestId('status').textContent).toBe('COMPLETING');
    expect(screen.getByTestId('speed').textContent).toBe('2048');
    expect(screen.getByTestId('eta').textContent).toBe('30');
  });

  it('a stage-less transfer:stalled still raises isStalled', async () => {
    await mount();
    expect(screen.getByTestId('isStalled').textContent).toBe('false');
    emit('transfer:stalled', stagelessEvent({ isStalled: true, stalledSince: 1234, speed: 0 }));
    expect(screen.getByTestId('isStalled').textContent).toBe('true');
  });

  it('a stage-less payload updates the base fields WITHOUT dropping a known stage', async () => {
    await mount();
    emit('transfer:progress', stagelessEvent({
      progress: 50, stage: 'library_copy', localProgress: 63,
    }));
    expect(screen.getByTestId('stage').textContent).toBe('library_copy');

    // Both halves at once: base fields move, final-mile group is preserved.
    emit('transfer:progress', stagelessEvent({ status: 'COMPLETING', progress: 92, speed: 99 }));

    expect(screen.getByTestId('progress').textContent).toBe('92');
    expect(screen.getByTestId('status').textContent).toBe('COMPLETING');
    expect(screen.getByTestId('speed').textContent).toBe('99');
    expect(screen.getByTestId('stage').textContent).toBe('library_copy');
    expect(screen.getByTestId('localProgress').textContent).toBe('63');
  });

  it('carries the SSE-merged stage through a REST refetch that omits it', async () => {
    await mount();
    emit('transfer:progress', stagelessEvent({
      status: 'COMPLETED', progress: 100, stage: 'plex_scan', localProgress: 100,
    }));
    expect(screen.getByTestId('stage').textContent).toBe('plex_scan');

    // The provider refetches on this window event; the endpoint has no stage.
    await act(async () => {
      window.dispatchEvent(new CustomEvent('refreshDownloadingMovies'));
      await new Promise((r) => setTimeout(r, 600));
    });

    await waitFor(() => expect(screen.getByTestId('stage').textContent).toBe('plex_scan'));
  });
});

// --- Episodes ---

const EpisodeProbe: React.FC = () => {
  const { downloadingEpisodes } = useDownloadingEpisodes();
  const e = downloadingEpisodes[0];
  if (!e) return <div data-testid="ep-empty">empty</div>;
  return (
    <div>
      <span data-testid="ep-stage">{e.putioTransfer.stage ?? 'none'}</span>
      <span data-testid="ep-progress">{e.putioTransfer.progress}</span>
      <span data-testid="ep-status">{e.putioTransfer.status}</span>
      <span data-testid="ep-isStalled">{String(e.putioTransfer.isStalled)}</span>
      <span data-testid="ep-localProgress">{String(e.putioTransfer.localProgress ?? 'null')}</span>
    </div>
  );
};

const restEpisodeRow = () => ({
  id: '11',
  tvshow: { id: 1396, name: 'Breaking Bad' },
  seasonNumber: 1,
  episodeNumber: 2,
  episodeTitle: 'Cat in the Bag',
  status: 'acquiring',
  requestedBy: 'bob',
  requestedAt: '2026-08-24T00:00:00.000Z',
  putioTransferId: 909,
  putioTransferStatus: 'DOWNLOADING',
  putioTransferProgress: 30,
  putioTransferCompletionProgress: null,
  putioTransferSpeed: 500,
  putioTransferEta: 60,
  putioTransferAddedAt: '2026-08-24T00:00:00.000Z',
  putioTransferCompletedAt: null,
});

const episodeEvent = (over: Record<string, unknown> = {}) => ({
  requestId: '11',
  title: 'Breaking Bad',
  transferId: 909,
  status: 'DOWNLOADING',
  progress: 30,
  completionProgress: null,
  speed: 500,
  eta: 60,
  isStalled: false,
  stalledSince: null,
  timestamp: 1,
  ...over,
});

describe('DownloadingEpisodesContext — final-mile stage merge', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k];
    // The global setup stubs localStorage.getItem to always return null; the
    // episodes provider bails out with an empty list without an authToken.
    (window.localStorage.getItem as unknown as ReturnType<typeof vi.fn>).mockReturnValue('test-token');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => [restEpisodeRow()],
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    (window.localStorage.getItem as unknown as ReturnType<typeof vi.fn>).mockReturnValue(null);
  });

  const mount = async () => {
    render(
      <DownloadingEpisodesProvider>
        <EpisodeProbe />
      </DownloadingEpisodesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('ep-stage')).toBeTruthy());
  };

  it('merges a stage-bearing payload, then preserves it across a stage-less one', async () => {
    await mount();
    expect(screen.getByTestId('ep-stage').textContent).toBe('none');

    emit('transfer:progress', episodeEvent({
      status: 'COMPLETED', progress: 100, stage: 'library_download', localProgress: 12,
    }));
    expect(screen.getByTestId('ep-stage').textContent).toBe('library_download');

    emit('transfer:progress', episodeEvent({ status: 'COMPLETED', progress: 100, speed: 0 }));
    expect(screen.getByTestId('ep-stage').textContent).toBe('library_download');
    expect(screen.getByTestId('ep-localProgress').textContent).toBe('12');
  });

  // C1 regression — see the movie-side comment. Identical code, identical bug.
  it('a stage-less payload still updates progress, status and isStalled', async () => {
    await mount();
    expect(screen.getByTestId('ep-progress').textContent).toBe('30');

    emit('transfer:progress', episodeEvent({ status: 'COMPLETING', progress: 77 }));
    expect(screen.getByTestId('ep-progress').textContent).toBe('77');
    expect(screen.getByTestId('ep-status').textContent).toBe('COMPLETING');

    emit('transfer:stalled', episodeEvent({ progress: 77, status: 'COMPLETING', isStalled: true, stalledSince: 99 }));
    expect(screen.getByTestId('ep-isStalled').textContent).toBe('true');
  });

  it('a payload differing ONLY in stage still updates state (the unchanged short-circuit)', async () => {
    await mount();
    const base = {
      status: 'COMPLETED', progress: 100, speed: 0, eta: null,
      localProgress: null, localSpeed: null, localEta: null,
      localBytesDone: null, localSizeBytes: null, processorStale: false,
    };
    emit('transfer:progress', episodeEvent({ ...base, stage: 'library_copy' }));
    expect(screen.getByTestId('ep-stage').textContent).toBe('library_copy');
    emit('transfer:progress', episodeEvent({ ...base, stage: 'plex_scan' }));
    expect(screen.getByTestId('ep-stage').textContent).toBe('plex_scan');
  });
});

// --- plexMissing: REST-only flag the SSE merge must never clear ---

const PlexMissingMovieProbe: React.FC = () => {
  const { downloadingMovies } = useDownloadingMovies();
  const m = downloadingMovies[0];
  if (!m) return <div data-testid="pm-empty">empty</div>;
  return (
    <div>
      <span data-testid="pm-plexMissing">{String(m.putioTransfer.plexMissing)}</span>
      <span data-testid="pm-progress">{m.putioTransfer.progress}</span>
    </div>
  );
};

const PlexMissingEpisodeProbe: React.FC = () => {
  const { downloadingEpisodes } = useDownloadingEpisodes();
  const e = downloadingEpisodes[0];
  if (!e) return <div data-testid="pme-empty">empty</div>;
  return (
    <div>
      <span data-testid="pme-plexMissing">{String(e.putioTransfer.plexMissing)}</span>
      <span data-testid="pme-progress">{e.putioTransfer.progress}</span>
    </div>
  );
};

describe('DownloadingMoviesContext — plexMissing', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k];
    getDownloadingMoviesMock.mockReset();
  });

  const mount = async (row: ReturnType<typeof restMovieRow>) => {
    getDownloadingMoviesMock.mockResolvedValue([row]);
    render(
      <DownloadingMoviesProvider>
        <PlexMissingMovieProbe />
      </DownloadingMoviesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('pm-plexMissing')).toBeTruthy());
  };

  it('maps the REST value', async () => {
    const row = restMovieRow();
    (row.putioTransfer as Record<string, unknown>).plexMissing = true;
    await mount(row);
    expect(screen.getByTestId('pm-plexMissing').textContent).toBe('true');
  });

  it('treats a missing field (older backend) as false', async () => {
    await mount(restMovieRow());
    expect(screen.getByTestId('pm-plexMissing').textContent).toBe('false');
  });

  it('an SSE progress / stalled / resumed update does not clear it', async () => {
    const row = restMovieRow();
    (row.putioTransfer as Record<string, unknown>).plexMissing = true;
    await mount(row);

    emit('transfer:progress', stagelessEvent({ status: 'COMPLETED', progress: 100, speed: 0 }));
    expect(screen.getByTestId('pm-progress').textContent).toBe('100');
    expect(screen.getByTestId('pm-plexMissing').textContent).toBe('true');

    emit('transfer:stalled', stagelessEvent({ status: 'COMPLETED', progress: 100, isStalled: true, stalledSince: 5 }));
    emit('transfer:resumed', stagelessEvent({ status: 'COMPLETED', progress: 100 }));
    expect(screen.getByTestId('pm-plexMissing').textContent).toBe('true');
  });
});

describe('DownloadingEpisodesContext — plexMissing', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k];
    (window.localStorage.getItem as unknown as ReturnType<typeof vi.fn>).mockReturnValue('test-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    (window.localStorage.getItem as unknown as ReturnType<typeof vi.fn>).mockReturnValue(null);
  });

  const mount = async (row: Record<string, unknown>) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [row] }));
    render(
      <DownloadingEpisodesProvider>
        <PlexMissingEpisodeProbe />
      </DownloadingEpisodesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('pme-plexMissing')).toBeTruthy());
  };

  it('maps putioTransferPlexMissing from REST', async () => {
    await mount({ ...restEpisodeRow(), putioTransferPlexMissing: true });
    expect(screen.getByTestId('pme-plexMissing').textContent).toBe('true');
  });

  it('treats a missing field (older backend) as false', async () => {
    await mount(restEpisodeRow());
    expect(screen.getByTestId('pme-plexMissing').textContent).toBe('false');
  });

  it('an SSE progress update does not clear it', async () => {
    await mount({ ...restEpisodeRow(), putioTransferPlexMissing: true });
    emit('transfer:progress', episodeEvent({ status: 'COMPLETED', progress: 100, speed: 0 }));
    expect(screen.getByTestId('pme-progress').textContent).toBe('100');
    expect(screen.getByTestId('pme-plexMissing').textContent).toBe('true');
  });
});

describe('DownloadingMoviesContext — Radarr stages', () => {
  const radarrRow = (status: string, id = '7') => ({
    ...restMovieRow(),
    id,
    provider: 'radarr',
    putioTransfer: { ...restMovieRow().putioTransfer, id: null, status, progress: 30 },
  });

  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k];
    getDownloadingMoviesMock.mockReset();
  });

  const mount = async () => {
    render(
      <DownloadingMoviesProvider>
        <MovieProbe />
      </DownloadingMoviesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('stage')).toBeTruthy());
  };

  it('derives the stage from Radarr\'s queue state on the REST row', async () => {
    getDownloadingMoviesMock.mockResolvedValue([radarrRow('queued')]);
    await mount();
    expect(screen.getByTestId('stage').textContent).toBe('arr_queued');
  });

  it('moves the stage along with Radarr SSE ticks', async () => {
    getDownloadingMoviesMock.mockResolvedValue([radarrRow('downloading')]);
    await mount();
    expect(screen.getByTestId('stage').textContent).toBe('arr_downloading');

    emit('transfer:progress', stagelessEvent({ transferId: null, provider: 'radarr', status: 'importing', progress: 100 }));
    expect(screen.getByTestId('stage').textContent).toBe('arr_importing');
    expect(screen.getByTestId('progress').textContent).toBe('100');
  });

  it('a REST refetch takes the new Radarr state rather than carrying the old stage', async () => {
    getDownloadingMoviesMock.mockResolvedValueOnce([radarrRow('downloading')]).mockResolvedValue([radarrRow('importPending')]);
    await mount();
    expect(screen.getByTestId('stage').textContent).toBe('arr_downloading');
    act(() => { window.dispatchEvent(new Event('refreshDownloadingMovies')); });
    await waitFor(() => expect(screen.getByTestId('stage').textContent).toBe('arr_importing'));
  });
});

describe('DownloadingEpisodesContext — Sonarr stages (PLX-221)', () => {
  const sonarrEpisodeRow = (status: string, over: Record<string, unknown> = {}) => ({
    ...restEpisodeRow(),
    putioTransferId: null,
    putioTransferStatus: null,
    putioTransferProgress: null,
    acquisitionProvider: 'sonarr',
    providerProgress: { status, progress: 30, speed: 100, eta: 60, sizeBytes: 1000, sizeLeftBytes: 700 },
    ...over,
  });

  let rows: unknown[] = [];

  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k];
    (window.localStorage.getItem as unknown as ReturnType<typeof vi.fn>).mockReturnValue('test-token');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => ({ ok: true, status: 200, json: async () => rows })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    (window.localStorage.getItem as unknown as ReturnType<typeof vi.fn>).mockReturnValue(null);
  });

  const mount = async () => {
    render(
      <DownloadingEpisodesProvider>
        <EpisodeProbe />
      </DownloadingEpisodesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('ep-stage')).toBeTruthy());
  };

  it('lists an acquiring Sonarr episode with no put.io transfer, with its Arr stage and progress', async () => {
    rows = [sonarrEpisodeRow('queued')];
    await mount();
    expect(screen.getByTestId('ep-stage').textContent).toBe('arr_queued');
    expect(screen.getByTestId('ep-progress').textContent).toBe('30');
  });

  it('leaves out a waiting Sonarr episode', async () => {
    rows = [sonarrEpisodeRow('queued', { status: 'wanted' })];
    render(
      <DownloadingEpisodesProvider>
        <EpisodeProbe />
      </DownloadingEpisodesProvider>
    );
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.getByTestId('ep-empty')).toBeTruthy();
  });

  it('moves the stage along with Sonarr SSE ticks', async () => {
    rows = [sonarrEpisodeRow('downloading')];
    await mount();
    expect(screen.getByTestId('ep-stage').textContent).toBe('arr_downloading');
    emit('transfer:progress', episodeEvent({ transferId: null, provider: 'sonarr', status: 'importing', progress: 100 }));
    expect(screen.getByTestId('ep-stage').textContent).toBe('arr_importing');
    expect(screen.getByTestId('ep-progress').textContent).toBe('100');
  });
});
