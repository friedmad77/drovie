/**
 * The details panel must show the Plex warnings whether or not the backend has
 * sent a final-mile `stage` yet: a deployment with no processor never does,
 * and that is exactly when a stuck-looking download needs explaining.
 *//* eslint-disable @typescript-eslint/no-explicit-any */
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

describe('TransferProgress — Plex warnings', () => {
  const runner = { title: 'The Runner', year: 2026, tmdbId: 1386315 };

  beforeEach(() => {
    for (const k of Object.keys(h.handlers)) delete h.handlers[k];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({}) }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows what Plex matched before any stage arrives', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Runner" initialStatus="SEEDING"
      initialProgress={100} plexMismatch={runner} />);
    await waitFor(() => expect(screen.getByTestId('plex-warning'))
      .toHaveTextContent('Plex matched this as The Runner (2026). Fix the match in Plex.'));
  });

  it('shows "Not found on Plex" before any stage arrives', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Runner" plexMissing />);
    await waitFor(() => expect(screen.getByTestId('plex-warning')).toHaveTextContent('Not found on Plex'));
  });

  it('hands the warning to the stepper once a stage arrives', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Runner" plexMismatch={runner} />);
    emit(event({ status: 'SEEDING', progress: 100, stage: 'library_download', localProgress: null }));
    await waitFor(() => expect(screen.getByTestId('stage-caption'))
      .toHaveTextContent('Plex matched this as The Runner (2026). Fix the match in Plex.'));
    expect(screen.queryByTestId('plex-warning')).toBeNull();
  });

  it('shows nothing extra without a warning', async () => {
    render(<TransferProgress transferId={4242} restAccess={false} initialName="Runner" />);
    await waitFor(() => expect(screen.getByText('Runner')).toBeTruthy());
    expect(screen.queryByTestId('plex-warning')).toBeNull();
  });
});
