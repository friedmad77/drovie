import { afterEach, describe, expect, it, vi } from 'vitest';

// basePath.ts reads import.meta.env.BASE_URL at module load, so each case
// stubs the env and re-imports a fresh copy.
const load = async (base: string) => {
  vi.resetModules();
  vi.stubEnv('BASE_URL', base);
  return import('../../../src/shared/utils/basePath');
};

describe('basePath', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults to the domain root', async () => {
    const m = await load('/');
    expect(m.BASE_PATH).toBe('/');
    expect(m.ROUTER_BASENAME).toBe('/');
    expect(m.appUrl('static/x.png')).toBe('/static/x.png');
    expect(m.appUrl('/sw.js')).toBe('/sw.js');
    expect(m.appUrl()).toBe('/');
  });

  it('supports a sub-path', async () => {
    const m = await load('/plex/');
    expect(m.BASE_PATH).toBe('/plex/');
    expect(m.ROUTER_BASENAME).toBe('/plex');
    expect(m.appUrl('static/x.png')).toBe('/plex/static/x.png');
    expect(m.appUrl('/api/login/posters')).toBe('/plex/api/login/posters');
  });

  it('toAppUrl keeps /plex deployments byte-identical', async () => {
    const m = await load('/plex/');
    expect(m.toAppUrl('/plex/movie/1')).toBe('/plex/movie/1');
    expect(m.toAppUrl('/plex')).toBe('/plex/');
    expect(m.toAppUrl('/requests')).toBe('/plex/requests');
    expect(m.toAppUrl('plex/requests')).toBe('/plex/requests');
    expect(m.toAppUrl('')).toBe('/plex/');
    expect(m.toAppUrl(undefined)).toBe('/plex/');
    expect(m.toAppUrl('https://a.example/b')).toBe('https://a.example/b');
  });

  it('toAppUrl reads legacy /plex values as base-relative at the root', async () => {
    const m = await load('/');
    expect(m.toAppUrl('/plex/movie/1')).toBe('/movie/1');
    expect(m.toAppUrl('/plex')).toBe('/');
    expect(m.toAppUrl('/plexhub')).toBe('/plexhub');
  });
});
