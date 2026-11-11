import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import apiClient from '../../../src/shared/utils/apiClient';

describe('apiClient follows methods', () => {
  beforeEach(() => {
    global.fetch = vi.fn();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const okJson = (body: unknown) =>
    Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    } as Response);

  it('getTrackedRequests GETs /api/follows/requests', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockReturnValue(
      okJson({ movies: [], shows: [] })
    );
    const res = await apiClient.getTrackedRequests();
    expect(res).toEqual({ movies: [], shows: [] });
    const url = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(String(url)).toContain('/api/follows/requests');
  });

  it('follow POSTs to /api/follows/:type/:id', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockReturnValue(
      okJson({ contentType: 'movie', mediaId: 550, followerCount: 13 })
    );
    const res = await apiClient.follow('movie', 550);
    expect(res.followerCount).toBe(13);
    const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain('/api/follows/movie/550');
    expect((init as RequestInit).method).toBe('POST');
  });

  it('unfollow DELETEs /api/follows/:type/:id', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockReturnValue(
      okJson({ contentType: 'show', mediaId: 1399, followerCount: 0 })
    );
    const res = await apiClient.unfollow('show', 1399);
    expect(res.followerCount).toBe(0);
    const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain('/api/follows/show/1399');
    expect((init as RequestInit).method).toBe('DELETE');
  });
});
