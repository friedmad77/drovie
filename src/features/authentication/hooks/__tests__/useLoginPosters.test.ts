import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useLoginPosters } from '../useLoginPosters';

const mockFetch = (body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  );

describe('useLoginPosters', () => {
  afterEach(() => vi.restoreAllMocks());

  it('drops empty rows so a new server shows no rows at all (PLX-348)', async () => {
    mockFetch({ rows: [[], [], [], []], totalPosters: 0 });
    const { result } = renderHook(() => useLoginPosters());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.posterRows).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  it('keeps rows that have posters', async () => {
    const poster = { id: 1, posterPath: '/a.jpg', title: 'A', type: 'movie' };
    mockFetch({ rows: [[poster], [], [poster], []], totalPosters: 2 });
    const { result } = renderHook(() => useLoginPosters());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.posterRows).toEqual([[poster], [poster]]);
  });
});
