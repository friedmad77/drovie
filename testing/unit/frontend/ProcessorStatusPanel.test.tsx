import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProcessorStatusPanel } from '../../../src/features/settings/components/ProcessorStatusPanel';

const snapshot = (over = {}) => ({
  reachable: true, unreachableReason: null, snapshotAgeMs: 100,
  status: {
    schema: 1, state: 'idle', transfers: [], errors_in_log: 2,
    paused: { active: false, until_epoch: null, reason: null },
    mount: { path: '/Volumes/MediaLibrary', ok: false },
    disk: { free_bytes: 1163077324800 },
    last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'nothing to do (2s)' },
    schedule: '*/5 * * * *', stale_seconds: 0,
  },
  ...over,
});

beforeEach(() => {
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => snapshot() }) as never;
});

describe('ProcessorStatusPanel', () => {
  it('surfaces a bad mount', async () => {
    render(<ProcessorStatusPanel />);
    await waitFor(() => expect(screen.getByTestId('processor-mount')).toHaveTextContent(/not mounted/i));
  });

  it('surfaces the error count', async () => {
    render(<ProcessorStatusPanel />);
    await waitFor(() => expect(screen.getByTestId('processor-errors')).toHaveTextContent('2'));
  });

  it('renders mount.ok: false as "not mounted" (regression guard)', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          mount: { path: '/Volumes/MediaLibrary', ok: false },
          disk: { free_bytes: 0 },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'nothing to do (2s)' },
          schedule: '*/5 * * * *', stale_seconds: 0,
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    await waitFor(() => expect(screen.getByTestId('processor-mount')).toHaveTextContent(/not mounted/i));
  });

  it('renders mount.ok: true as "mounted"', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          mount: { path: '/Volumes/MediaLibrary', ok: true },
          disk: { free_bytes: 0 },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'nothing to do (2s)' },
          schedule: '*/5 * * * *', stale_seconds: 0,
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    const el = await screen.findByTestId('processor-mount');
    expect(el).toHaveTextContent(/^mounted/i);
    expect(el).not.toHaveTextContent(/not mounted/i);
  });

  it('renders mount.ok: null with a path as "check unavailable", not "not mounted"', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          mount: { path: '/Volumes/MediaLibrary', ok: null },
          disk: { free_bytes: 0 },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'nothing to do (2s)' },
          schedule: '*/5 * * * *', stale_seconds: 0,
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    const el = await screen.findByTestId('processor-mount');
    expect(el).toHaveTextContent(/check unavailable/i);
    expect(el).not.toHaveTextContent(/not mounted/i);
    // Knowing WHICH path went unprobed is the useful part of this state.
    expect(el).toHaveTextContent('/Volumes/MediaLibrary');
  });

  // --- mount.ok === null means TWO things, separated by mount.path -------
  // Verified against the live daemon: an unreachable mount binary yields
  // {"path":"/Volumes/MediaLibrary","ok":null}; an unset MEDIA_MOUNT_POINT
  // yields {"path":null,"ok":null}. The first is a fault, the second is normal.
  it('renders mount.ok: null with NO path as "not configured", muted rather than amber', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          mount: { path: null, ok: null },
          disk: { free_bytes: 0 },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'nothing to do (2s)' },
          schedule: '*/5 * * * *', stale_seconds: 0,
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    const el = await screen.findByTestId('processor-mount');
    expect(el).toHaveTextContent(/not configured/i);
    expect(el).not.toHaveTextContent(/not mounted/i);
    expect(el).not.toHaveTextContent(/check unavailable/i);
    // An unset mount point is a NORMAL state — amber would cry wolf.
    expect(el.className).not.toMatch(/yellow/);
  });

  // --- staleness banner --------------------------------------------------
  // Mirrors isSnapshotUsable() in the backend: reachable is NOT sufficient,
  // because the daemon can be reachable and still serving a stale last-good
  // reading with source_error set.
  it('warns when the daemon is REACHABLE but reporting source_error', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        reachable: true,
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          // A stale mount.ok:true is exactly the dangerous case: green, with
          // no warning, for a share that may have dropped since.
          mount: { path: '/Volumes/MediaLibrary', ok: true },
          disk: { free_bytes: 100 },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'ok' },
          schedule: '*/5 * * * *', stale_seconds: 0,
          source_error: 'probe timed out',
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    const banner = await screen.findByTestId('processor-stale-banner');
    expect(banner).toHaveTextContent(/last known reading/i);
    expect(banner).toHaveTextContent(/probe timed out/i);
  });

  it('warns when reachable but stale_seconds exceeds the trusted window, and shows the age', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        reachable: true,
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          mount: { path: '/Volumes/MediaLibrary', ok: true },
          disk: { free_bytes: 100 },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'ok' },
          schedule: '*/5 * * * *', stale_seconds: 120,
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    const banner = await screen.findByTestId('processor-stale-banner');
    expect(banner).toHaveTextContent('120s old');
  });

  it('does NOT warn on a fresh, reachable, error-free reading', async () => {
    render(<ProcessorStatusPanel />);
    await screen.findByTestId('processor-mount');
    expect(screen.queryByTestId('processor-stale-banner')).toBeNull();
  });

  // Upper bound for the fetch-age arm. Without this the arm could be deleted
  // outright and the suite would stay green: the 30_000 case below only pins
  // the NOT-tripping side.
  it('warns when OUR OWN fetch age exceeds the trusted window, with the daemon otherwise healthy', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      // Reachable, no source_error, daemon-side stale_seconds low — the fetch
      // age is the ONLY thing that can trip the banner here.
      json: async () => snapshot({ reachable: true, snapshotAgeMs: 90_000 }),
    }) as never;
    render(<ProcessorStatusPanel />);
    const banner = await screen.findByTestId('processor-stale-banner');
    expect(banner).toHaveTextContent('90s old');
  });

  it('does NOT warn at the backend idle poll cadence (30s fetch age) — that would flap', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({ snapshotAgeMs: 30_000 }),
    }) as never;
    render(<ProcessorStatusPanel />);
    await screen.findByTestId('processor-mount');
    expect(screen.queryByTestId('processor-stale-banner')).toBeNull();
  });

  it('shows an unavailable state rather than an error when unreachable', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ reachable: false, unreachableReason: 'refused', snapshotAgeMs: null, status: null }),
    }) as never;
    render(<ProcessorStatusPanel />);
    await waitFor(() => expect(screen.getByTestId('processor-unavailable')).toBeInTheDocument());
    expect(screen.getByTestId('processor-unavailable')).toHaveTextContent(/downloads are unaffected/i);
  });

  it('renders a full disk (free_bytes: 0) as "0 B", not NaN', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          mount: { path: '/Volumes/MediaLibrary', ok: true },
          disk: { free_bytes: 0 },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'nothing to do (2s)' },
          schedule: '*/5 * * * *', stale_seconds: 0,
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    await waitFor(() => expect(screen.getByText('0 B')).toBeInTheDocument());
    expect(document.body).not.toHaveTextContent(/NaN/);
  });

  it('renders free_bytes: null as an em-dash', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => snapshot({
        status: {
          schema: 1, state: 'idle', transfers: [], errors_in_log: 0,
          paused: { active: false, until_epoch: null, reason: null },
          mount: { path: '/Volumes/MediaLibrary', ok: true },
          disk: { free_bytes: null },
          last_run: { at: '2026-08-24 23:40:03', at_epoch: 1, outcome: 'nothing to do (2s)' },
          schedule: '*/5 * * * *', stale_seconds: 0,
        },
      }),
    }) as never;
    render(<ProcessorStatusPanel />);
    await waitFor(() => expect(screen.getByText('—')).toBeInTheDocument());
  });
});
