import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installApiAuthFetch, isDrovieApiUrl } from '../../../src/shared/utils/apiAuthFetch';

describe('apiAuthFetch (PLX-398)', () => {
  const realFetch = window.fetch;
  let spy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    spy = vi.fn().mockResolvedValue(new Response('{}'));
    window.fetch = spy as unknown as typeof window.fetch;
    vi.mocked(localStorage.getItem).mockImplementation((k: string) => (k === 'authToken' ? 'tok' : null));
    installApiAuthFetch();
  });

  afterEach(() => {
    window.fetch = realFetch;
    vi.mocked(localStorage.getItem).mockImplementation(() => null);
  });

  const authOf = (call: number) => new Headers((spy.mock.calls[call][1] as RequestInit | undefined)?.headers).get('Authorization');

  it('adds the bearer token to same-origin API calls', async () => {
    await window.fetch('/api/movies/123/recommendations');
    expect(authOf(0)).toBe('Bearer tok');
  });

  it('keeps an Authorization header the caller set', async () => {
    await window.fetch('/api/movies/1', { headers: { Authorization: 'Bearer other' } });
    expect(authOf(0)).toBe('Bearer other');
  });

  it('never sends the token to another origin', async () => {
    await window.fetch('https://image.tmdb.org/api/x');
    expect(authOf(0)).toBeNull();
  });

  it('leaves non-API paths alone', async () => {
    await window.fetch('/version.json');
    expect(authOf(0)).toBeNull();
  });

  it('recognises only Drovie API URLs', () => {
    const origins = new Set([window.location.origin]);
    expect(isDrovieApiUrl('/drovie/api/tv/1', origins)).toBe(true);
    expect(isDrovieApiUrl('https://evil.example/api/tv/1', origins)).toBe(false);
  });
});
