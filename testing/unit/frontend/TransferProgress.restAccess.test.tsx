/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';

/**
 * The whole `/api/putio` router is `requireAdmin` on the backend, so a
 * non-admin requester watching their own download cannot poll
 * `GET /api/putio/transfers/:id`. Without `restAccess={false}` they would get a
 * 403 and TransferProgress would paint a red "Transfer Error" card over a
 * perfectly healthy download — which is the opposite of the point of showing
 * them the progress at all.
 *
 * SSE-only mode: no REST call, no error card, numbers off the
 * `transfer:progress` broadcast (which every authenticated client receives).
 */

const h = vi.hoisted(() => ({
  handlers: {} as Record<string, Array<(data: any) => void>>,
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

import { TransferProgress } from '../../../src/shared/components/TransferProgress';

const emit = (data: any) => {
  act(() => {
    (h.handlers['transfer:progress'] || []).forEach((fn) => fn(data));
  });
};

const event = (over: Record<string, unknown> = {}) => ({
  requestId: '7',
  title: 'Fight Club',
  transferId: 4242,
  status: 'DOWNLOADING',
  progress: 55,
  completionProgress: null,
  speed: 1024,
  eta: 60,
  isStalled: false,
  stalledSince: null,
  timestamp: 1,
  ...over,
});

describe('TransferProgress — restAccess', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    for (const k of Object.keys(h.handlers)) delete h.handlers[k];
    fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: 'forbidden' }),
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never calls the admin-only endpoint when restAccess is false', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Fight Club" />);
    await waitFor(() => expect(screen.getByText('Fight Club')).toBeTruthy());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/Transfer Error/)).toBeNull();
  });

  it('drives progress off SSE when there is no REST poll', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Fight Club" />);
    emit(event({ progress: 55 }));
    await waitFor(() => expect(screen.getByText(/55\.0% complete/)).toBeTruthy());
  });

  it('renders the stage stepper for a non-admin once a stage arrives', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Fight Club" />);
    emit(event({ status: 'COMPLETED', progress: 100, stage: 'library_copy', localProgress: 63 }));
    await waitFor(() =>
      expect(screen.getByTestId('stage-caption').textContent).toBe('Copying to media share')
    );
  });

  it('ignores SSE for a different transferId', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Fight Club" initialProgress={10} />);
    emit(event({ transferId: 9999, progress: 99 }));
    await waitFor(() => expect(screen.getByText(/10\.0% complete/)).toBeTruthy());
  });

  it('degrades to SSE-only instead of an error card when the REST poll 403s', async () => {
    // restAccess defaults to true (the admin path) but the server says no.
    render(<TransferProgress transferId={4242} initialName="Fight Club" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText(/Transfer Error/)).toBeNull();
    // `fetchMock` having been CALLED is not the barrier we need: the handler
    // ignores SSE base numbers until the 403 has been processed and
    // `restBlocked` flips (TransferProgress.tsx). An event emitted before that
    // is dropped and never retried, so a single emit here is a race that only
    // loses under load. Production never notices — SSE keeps broadcasting — so
    // the test does the same and re-emits until the flip has happened.
    await waitFor(() => {
      emit(event({ progress: 55 }));
      expect(screen.getByText(/55\.0% complete/)).toBeTruthy();
    });
  });

  // I2 — the non-admin seed comes off the request row (which already carries
  // putioTransferStatus/Progress/Speed/Eta), not a fabricated DOWNLOADING/0.
  // The wait is NOT bounded by the next tick: shouldEmit fires only on a
  // progress/completion/status change or a stall transition, a stalled
  // transfer backs off to 5 minutes, and a put.io-COMPLETED transfer on a
  // no-processor deployment stops emitting altogether.
  it('renders the seeded status, progress, speed and eta before any SSE arrives', async () => {
    render(
      <TransferProgress
        transferId={4242}
        restAccess={false}
        initialName="Fight Club"
        initialStatus="DOWNLOADING"
        initialProgress={87}
        initialSpeed={2048}
        initialEta={45}
      />
    );
    await waitFor(() => expect(screen.getByText(/87\.0% complete/)).toBeTruthy());
    expect(screen.getByText(/Speed: 2 KB\/s/)).toBeTruthy();
    expect(screen.getByText(/ETA: 45s/)).toBeTruthy();
    // The fabricated-zero regression: never show 0% for a transfer at 87%.
    expect(screen.queryByText(/0\.0% complete/)).toBeNull();
  });

  it('still surfaces a genuine server error (500) as an error card', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    render(<TransferProgress transferId={4242} initialName="Fight Club" />);
    await waitFor(() => expect(screen.getByText(/Transfer Error/)).toBeTruthy());
  });
});
