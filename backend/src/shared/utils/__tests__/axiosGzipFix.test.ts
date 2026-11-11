import { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';

import { applyTmdbAcceptEncodingFix } from '../axiosGzipFix';

type ConfigOverrides = {
  url?: string;
  baseURL?: string;
  headers?: Record<string, string> | null;
};

function makeConfig(overrides: ConfigOverrides = {}): InternalAxiosRequestConfig {
  const { headers, ...rest } = overrides;
  const headerObj =
    headers === undefined
      ? new AxiosHeaders()
      : headers === null
        ? undefined
        : new AxiosHeaders(headers);
  return {
    url: '',
    headers: headerObj,
    ...rest,
  } as unknown as InternalAxiosRequestConfig;
}

describe('applyTmdbAcceptEncodingFix', () => {
  it('adds Accept-Encoding: identity when URL points at TMDB', () => {
    const c = applyTmdbAcceptEncodingFix(makeConfig({
      url: 'https://api.themoviedb.org/3/tv/1396',
    }));
    expect(c.headers['Accept-Encoding']).toBe('identity');
  });

  it('matches TMDB when host is set via baseURL', () => {
    const c = applyTmdbAcceptEncodingFix(makeConfig({
      baseURL: 'https://api.themoviedb.org/3',
      url: '/tv/1396',
    }));
    expect(c.headers['Accept-Encoding']).toBe('identity');
  });

  it('leaves non-TMDB requests untouched', () => {
    const c = applyTmdbAcceptEncodingFix(makeConfig({
      url: 'https://plex.tv/api/users',
    }));
    expect(c.headers['Accept-Encoding']).toBeUndefined();
  });

  it('does not override an explicit caller-supplied Accept-Encoding', () => {
    const c = applyTmdbAcceptEncodingFix(makeConfig({
      url: 'https://api.themoviedb.org/3/tv/1396',
      headers: { 'Accept-Encoding': 'gzip' },
    }));
    expect(c.headers['Accept-Encoding']).toBe('gzip');
  });

  it('does not override an explicit lowercase accept-encoding', () => {
    const c = applyTmdbAcceptEncodingFix(makeConfig({
      url: 'https://api.themoviedb.org/3/tv/1396',
      headers: { 'accept-encoding': 'br' },
    }));
    // AxiosHeaders is case-insensitive; read the canonical form.
    expect(String(c.headers.get('accept-encoding'))).toBe('br');
  });

  it('returns the same config object reference (mutates in place)', () => {
    const input = makeConfig({ url: 'https://api.themoviedb.org/3/movie/123' });
    const output = applyTmdbAcceptEncodingFix(input);
    expect(output).toBe(input);
  });

  it('is a no-op when headers is missing', () => {
    const input = makeConfig({ url: 'https://api.themoviedb.org/3/tv/1', headers: null });
    const output = applyTmdbAcceptEncodingFix(input);
    expect(output.headers).toBeUndefined();
  });
});
