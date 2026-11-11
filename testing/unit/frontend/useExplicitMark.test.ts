import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useExplicitMark } from '../../../src/features/personalization/hooks/useExplicitMark';
import type { ExplicitMark } from '../../../src/features/personalization/types';

// Hoisted so beforeEach can clear it — without this the Map leaks across
// tests and later cases see stale marks from earlier toggles.
const mockStore = vi.hoisted(() => ({
  state: new Map<string, ExplicitMark>(),
  subs: new Map<string, Set<() => void>>(),
}));

vi.mock('../../../src/features/personalization/services/explicitMarksStore', () => {
  const keyOf = (id: number, mt: string) => `${mt}:${id}`;
  return {
    getMark: (id: number, mt: string) => mockStore.state.get(keyOf(id, mt)) ?? 'none',
    setMark: (id: number, mt: string, mark: ExplicitMark) => {
      const k = keyOf(id, mt);
      mockStore.state.set(k, mark);
      mockStore.subs.get(k)?.forEach(fn => fn());
    },
    subscribe: (id: number, mt: string, fn: () => void) => {
      const k = keyOf(id, mt);
      if (!mockStore.subs.has(k)) mockStore.subs.set(k, new Set());
      mockStore.subs.get(k)!.add(fn);
      return () => mockStore.subs.get(k)!.delete(fn);
    },
    prime: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../../../src/features/personalization/services/tasteApi', () => ({
  postTasteSignals: vi.fn().mockResolvedValue(undefined),
  deleteTasteSignal: vi.fn().mockResolvedValue(undefined),
}));

import { prime } from '../../../src/features/personalization/services/explicitMarksStore';
import { postTasteSignals, deleteTasteSignal } from '../../../src/features/personalization/services/tasteApi';

describe('useExplicitMark (person)', () => {
  beforeEach(() => {
    mockStore.state.clear();
    mockStore.subs.clear();
    vi.clearAllMocks();
  });

  it('primes the explicit-marks cache with mediaType=person', async () => {
    renderHook(() => useExplicitMark(500, 'person'));
    await waitFor(() => expect(prime).toHaveBeenCalledWith('person'));
  });

  it('posts a person like signal when toggleLike is called', async () => {
    const { result } = renderHook(() => useExplicitMark(500, 'person'));

    await act(async () => {
      await result.current.toggleLike();
    });

    expect(postTasteSignals).toHaveBeenCalledWith([
      { tmdbId: 500, mediaType: 'person', kind: 'like', source: 'explicit', weight: 1.0 },
    ]);
    expect(result.current.mark).toBe('liked');
  });

  it('swaps liked → disliked and removes the opposing like signal server-side', async () => {
    const { result } = renderHook(() => useExplicitMark(500, 'person'));

    await act(async () => { await result.current.toggleLike(); });
    await act(async () => { await result.current.toggleDislike(); });

    expect(postTasteSignals).toHaveBeenLastCalledWith([
      { tmdbId: 500, mediaType: 'person', kind: 'dislike', source: 'explicit', weight: -1.0 },
    ]);
    expect(deleteTasteSignal).toHaveBeenCalledWith(500, 'person', 'like');
    expect(result.current.mark).toBe('disliked');
  });

  it('clears the mark on a re-tap and issues a scoped DELETE', async () => {
    const { result } = renderHook(() => useExplicitMark(500, 'person'));

    await act(async () => { await result.current.toggleLike(); });
    await act(async () => { await result.current.toggleLike(); });

    expect(deleteTasteSignal).toHaveBeenLastCalledWith(500, 'person', 'like');
    expect(result.current.mark).toBe('none');
  });
});
