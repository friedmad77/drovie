import { describe, it, expect } from 'vitest';
import { plexAddress } from '../plexAddress';

describe('plexAddress (PLX-350)', () => {
  it('decodes a local plex.direct name to IP and port', () => {
    expect(plexAddress('https://192-168-1-50.0123456789abcdef0123456789abcdef.plex.direct:32400'))
      .toEqual({ display: '192.168.1.50:32400', secure: true, plexDirect: true });
  });

  it('decodes a remote plex.direct name on a custom port', () => {
    expect(plexAddress('https://203-0-113-7.0123456789abcdef0123456789abcdef.plex.direct:24596').display)
      .toBe('203.0.113.7:24596');
  });

  it('leaves other hosts alone and fills in the default port', () => {
    expect(plexAddress('http://192.168.1.20:32400'))
      .toEqual({ display: '192.168.1.20:32400', secure: false, plexDirect: false });
    expect(plexAddress('https://plex.example.com').display).toBe('plex.example.com:443');
  });

  it('does not decode an impossible IP', () => {
    expect(plexAddress('https://999-1-1-1.abc123.plex.direct:32400').plexDirect).toBe(false);
  });

  it('returns unparseable input as-is', () => {
    expect(plexAddress('not a url')).toEqual({ display: 'not a url', secure: false, plexDirect: false });
  });
});
