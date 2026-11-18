import { matchProxyImageSource } from '../plex';

describe('matchProxyImageSource (SSRF allowlist)', () => {
  describe('allows legitimate image sources', () => {
    it.each([
      ['image.tmdb.org', 'TMDB'],
      ['www.themoviedb.org', 'TMDB'],
      ['fanart.tv', 'Fanart.tv'],
      ['assets.fanart.tv', 'Fanart.tv'],
      ['images.fanart.tv', 'Fanart.tv'],
      ['app.plex.tv', 'Plex'],
    ])('%s -> %s', (host, expected) => {
      expect(matchProxyImageSource(host, null)).toBe(expected);
    });

    it('allows plex.direct names for the configured server only (PLX-393)', () => {
      const configured = '192-168-1-50.abc123hash.plex.direct';
      expect(matchProxyImageSource('10-0-0-7.abc123hash.plex.direct', configured)).toBe('Plex');
      expect(matchProxyImageSource('192-168-1-50.otherhash.plex.direct', '192.168.1.50')).toBe('Plex');
    });

    it('allows the operator-configured Plex host (even a LAN host/IP)', () => {
      expect(matchProxyImageSource('plex-server.local', 'plex-server.local')).toBe('Plex');
      expect(matchProxyImageSource('192.168.1.50', '192.168.1.50')).toBe('Plex');
    });
  });

  describe('rejects everything else (SSRF protection)', () => {
    it.each([
      'example.com',
      '127.0.0.1',
      '169.254.169.254', // cloud metadata
      '192.168.1.1', // arbitrary LAN host that is NOT the configured Plex host
      'plex-server.local', // only allowed when it matches the configured plexHost
      'image.tmdb.org.evil.com', // subdomain-suffix spoof
      'evil-fanart.tv', // not a proper .fanart.tv subdomain
      'tmdb.org.attacker.net',
    ])('rejects %s', (host) => {
      expect(matchProxyImageSource(host, null)).toBeNull();
    });

    it('rejects plex.direct names for other servers: they resolve to any IP they encode (PLX-393)', () => {
      expect(matchProxyImageSource('127-0-0-1.attackerhash.plex.direct', null)).toBeNull();
      expect(matchProxyImageSource('169-254-169-254.attackerhash.plex.direct', '192.168.1.50')).toBeNull();
      expect(matchProxyImageSource('127-0-0-1.attackerhash.plex.direct', '192-168-1-50.abc123hash.plex.direct')).toBeNull();
    });

    it('rejects an arbitrary host even when a Plex host is configured', () => {
      expect(matchProxyImageSource('192.168.1.99', '192.168.1.50')).toBeNull();
      expect(matchProxyImageSource('127.0.0.1', 'plex-server.local')).toBeNull();
    });

    // Regression: the old code did url.includes('plex'); the hostname here contains
    // no allowlisted token, and the query string is never seen by this function.
    it('rejects internal hosts that previously bypassed via ?plex query trick', () => {
      // Caller passes only the parsed hostname; 'http://plex-server.local/?plex'
      // yields hostname 'plex-server.local', rejected unless it IS the Plex host.
      expect(matchProxyImageSource('plex-server.local', null)).toBeNull();
    });
  });
});
