import {
  isImageContentType,
  isNonPublicAddress,
  isSafePlexThumbPath,
  isSafeStreamProxyPath,
  plexDirectIp,
  resolvesToAllowedAddress,
} from '../plexProxySafety';

describe('isSafePlexThumbPath (PLX-391)', () => {
  it.each([
    '/library/metadata/12345/thumb/1699999999',
    '/library/metadata/1/thumb/2',
  ])('accepts %s', (path) => {
    expect(isSafePlexThumbPath(path)).toBe(true);
  });

  it.each([
    '/library/metadata/1/thumb/../../../../accounts',
    '/library/metadata/1/thumb/%2e%2e/%2e%2e/%2e%2e/%2e%2e/accounts',
    '/library/metadata/1/thumb/1?X-Plex-Token=x',
    '/library/metadata/1/thumb/1/../../../../status/sessions',
    '/library/metadata/abc/thumb/1',
    '/library/metadata/1/art/1',
    '/accounts',
    '',
    undefined,
    ['/library/metadata/1/thumb/1'],
  ])('rejects %p', (path) => {
    expect(isSafePlexThumbPath(path)).toBe(false);
  });
});

describe('isSafeStreamProxyPath (PLX-395)', () => {
  it.each([
    'master.m3u8',
    'session/1f2e3d4c-aaaa-bbbb-cccc-000000000000/base/index.m3u8',
    'session/abc/base/00001.ts',
    '00042.ts',
  ])('accepts %s', (path) => {
    expect(isSafeStreamProxyPath(path)).toBe(true);
  });

  it.each([
    '../../../../library/sections',
    'session/../../../../accounts',
    'session/abc/./x.ts',
    'session/abc/%2e%2e/x',
    'session//x.ts',
    '/accounts',
    '',
    'a?b',
  ])('rejects %p', (path) => {
    expect(isSafeStreamProxyPath(path)).toBe(false);
  });
});

describe('plexDirectIp', () => {
  it('decodes the IP a plex.direct name points at', () => {
    expect(plexDirectIp('127-0-0-1.0123456789abcdef.plex.direct')).toBe('127.0.0.1');
    expect(plexDirectIp('image.tmdb.org')).toBeNull();
  });
});

describe('isNonPublicAddress', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.5', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'])(
    '%s is non-public', (ip) => expect(isNonPublicAddress(ip)).toBe(true)
  );
  it.each(['1.1.1.1', '151.101.1.1', '2606:4700::1111'])(
    '%s is public', (ip) => expect(isNonPublicAddress(ip)).toBe(false)
  );
});

describe('resolvesToAllowedAddress (PLX-393)', () => {
  const table: Record<string, string[]> = {
    'image.tmdb.org': ['151.101.1.1'],
    'rebind.tmdb.org': ['127.0.0.1'],
    'plex.local': ['192.168.1.50'],
    '50-0-0-1.hash.plex.direct': ['192.168.1.50'],
    'other.lan': ['192.168.1.99'],
  };
  const lookup = async (host: string) => {
    if (!table[host]) throw new Error('ENOTFOUND');
    return table[host];
  };

  it('allows public addresses', async () => {
    expect(await resolvesToAllowedAddress('image.tmdb.org', null, lookup)).toBe(true);
  });

  it('refuses a public name that resolves to loopback', async () => {
    expect(await resolvesToAllowedAddress('rebind.tmdb.org', 'plex.local', lookup)).toBe(false);
  });

  it('allows a private address only when it is where the configured Plex server resolves', async () => {
    expect(await resolvesToAllowedAddress('50-0-0-1.hash.plex.direct', 'plex.local', lookup)).toBe(true);
    expect(await resolvesToAllowedAddress('other.lan', 'plex.local', lookup)).toBe(false);
  });

  it('refuses names that do not resolve', async () => {
    expect(await resolvesToAllowedAddress('nope.example', null, lookup)).toBe(false);
  });
});

describe('isImageContentType', () => {
  it('accepts image types and rejects everything else', () => {
    expect(isImageContentType('image/jpeg')).toBe(true);
    expect(isImageContentType('image/svg+xml; charset=utf-8')).toBe(true);
    expect(isImageContentType('text/html')).toBe(false);
    expect(isImageContentType('application/xml')).toBe(false);
    expect(isImageContentType(undefined)).toBe(false);
  });
});
