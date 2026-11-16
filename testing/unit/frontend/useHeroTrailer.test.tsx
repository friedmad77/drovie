import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const apiGet = vi.fn();
vi.mock('../../../src/shared/utils/apiClient', () => ({
  apiClient: { get: (...args: unknown[]) => apiGet(...args) },
}));

import { useHeroTrailer, __resetHeroTrailerCache } from '../../../src/shared/components/detail-hero/useHeroTrailer';

const videosResponse = (key: string | null) =>
  ({ ok: true, json: async () => ({ results: key ? [{ key, site: 'YouTube', type: 'Trailer' }] : [] }) }) as Response;

describe('useHeroTrailer', () => {
  beforeEach(() => {
    __resetHeroTrailerCache();
    apiGet.mockReset();
    vi.stubGlobal('fetch', vi.fn());
  });

  it('prefers the direct stream and keeps the YouTube key as the fallback', async () => {
    vi.mocked(fetch).mockResolvedValue(videosResponse('abc123'));
    apiGet.mockResolvedValue({ url: 'https://stream.test/muxed.mp4' });
    const { result } = renderHook(() => useHeroTrailer('movie', 693134, true));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(fetch).toHaveBeenCalledWith('/api/movies/693134/videos');
    expect(apiGet).toHaveBeenCalledWith('/api/movies/youtube/abc123/stream', { cache: false });
    expect(result.current).toEqual({ youtubeKey: 'abc123', streamUrl: 'https://stream.test/muxed.mp4', streamHasAudio: true });
  });

  it('marks a split (video-only) stream as silent', async () => {
    vi.mocked(fetch).mockResolvedValue(videosResponse('abc123'));
    apiGet.mockResolvedValue({ url: 'https://stream.test/v.mp4', videoUrl: 'https://stream.test/v.mp4', audioUrl: 'https://stream.test/a.m4a' });
    const { result } = renderHook(() => useHeroTrailer('tv', 95396, true));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(fetch).toHaveBeenCalledWith('/api/tv/95396/videos');
    expect(result.current?.streamHasAudio).toBe(false);
  });

  it('uses the embed alone when the stream endpoint fails', async () => {
    vi.mocked(fetch).mockResolvedValue(videosResponse('abc123'));
    apiGet.mockRejectedValue(new Error('503'));
    const { result } = renderHook(() => useHeroTrailer('movie', 1, true));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({ youtubeKey: 'abc123', streamUrl: null, streamHasAudio: false });
  });

  it('looks each title up once, and does not look up while disabled', async () => {
    vi.mocked(fetch).mockResolvedValue(videosResponse('abc123'));
    apiGet.mockResolvedValue({ url: 'https://stream.test/m.mp4' });
    renderHook(() => useHeroTrailer('movie', 2, false));
    expect(fetch).not.toHaveBeenCalled();

    const first = renderHook(() => useHeroTrailer('movie', 2, true));
    await waitFor(() => expect(first.result.current).not.toBeNull());
    const second = renderHook(() => useHeroTrailer('movie', '2', true));
    await waitFor(() => expect(second.result.current).not.toBeNull());
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('returns null for a title with no trailer, and retries on the next visit', async () => {
    vi.mocked(fetch).mockResolvedValue(videosResponse(null));
    const first = renderHook(() => useHeroTrailer('movie', 3, true));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(first.result.current).toBeNull();
    expect(apiGet).not.toHaveBeenCalled();

    renderHook(() => useHeroTrailer('movie', 3, true));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });
});
