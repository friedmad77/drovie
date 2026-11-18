import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { UpdatesOverview } from '../../utils/apiTypes';

const getUpdates = vi.fn();
vi.mock('../../utils/apiClient', () => {
  const client = { getUpdates: () => getUpdates() };
  return { apiClient: client, default: client };
});

import { useUpdateNotice, updateNoticeFor, publishUpdates, __resetUpdateNoticeForTests } from '../useUpdateNotice';

const overview = (over: Partial<UpdatesOverview> = {}, available = true): UpdatesOverview => ({
  current: { name: 'Drovie', version: '0.8.0', channel: 'stable', commit: null, apiVersion: 1, features: [], latest: null, updateAvailable: false },
  desired: { channel: null, pin: null, effectiveChannel: 'stable', target: 'stable' },
  appliedBy: null,
  checkEnabled: true,
  repo: 'friedmad77/drovie',
  check: {
    channel: 'stable', checkedAt: '2026-11-17T00:00:00Z', error: null, updateAvailable: available,
    latest: { version: available ? '0.9.0' : '0.8.0', commit: null, publishedAt: null, url: '', notes: '' },
    releases: [], nightlyCommits: [], behindBy: null,
  },
  ...over,
});

describe('update notice (PLX-376)', () => {
  beforeEach(() => {
    getUpdates.mockReset();
    __resetUpdateNoticeForTests();
  });

  it('marks an update only when one is out and the server follows a channel', () => {
    expect(updateNoticeFor(overview())).toEqual({ available: true, latest: 'Drovie 0.9.0' });
    expect(updateNoticeFor(overview({}, false)).available).toBe(false);
    expect(updateNoticeFor(overview({ checkEnabled: false })).available).toBe(false);
    expect(updateNoticeFor(overview({ desired: { channel: null, pin: '0.8.0', effectiveChannel: 'stable', target: '0.8.0' } })).available).toBe(false);
    expect(updateNoticeFor(null).available).toBe(false);
  });

  it('fetches once for admins and follows what the Updates page publishes', async () => {
    getUpdates.mockResolvedValue(overview());
    const a = renderHook(() => useUpdateNotice(true));
    const b = renderHook(() => useUpdateNotice(true));
    await waitFor(() => expect(a.result.current.available).toBe(true));
    expect(b.result.current.available).toBe(true);
    expect(getUpdates).toHaveBeenCalledTimes(1);

    act(() => publishUpdates(overview({}, false)));
    expect(a.result.current.available).toBe(false);
    expect(b.result.current.available).toBe(false);
  });

  it('fetches nothing for non-admins', () => {
    const { result } = renderHook(() => useUpdateNotice(false));
    expect(result.current.available).toBe(false);
    expect(getUpdates).not.toHaveBeenCalled();
  });

  it('marks nothing when the request fails', async () => {
    getUpdates.mockRejectedValue(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useUpdateNotice(true));
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(result.current.available).toBe(false);
    warn.mockRestore();
  });
});
