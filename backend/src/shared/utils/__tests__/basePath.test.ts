import { appPath, defaultAppUrl, getBasePath, toAppUrl } from '../basePath';

describe('basePath', () => {
  describe('getBasePath', () => {
    it.each([
      [undefined, ''],
      ['', ''],
      ['/', ''],
      ['/plex', '/plex'],
      ['/plex/', '/plex'],
      ['plex', '/plex'],
      [' /requests/ ', '/requests'],
    ])('normalizes %p to %p', (raw, expected) => {
      expect(getBasePath(raw)).toBe(expected);
    });
  });

  it('appPath joins without doubling slashes', () => {
    expect(appPath('movie/1', '/plex')).toBe('/plex/movie/1');
    expect(appPath('/movie/1', '')).toBe('/movie/1');
    expect(appPath('', '')).toBe('/');
    expect(appPath('', '/plex')).toBe('/plex/');
  });

  it('defaultAppUrl follows the base path', () => {
    expect(defaultAppUrl('/plex')).toBe('http://localhost:3000/plex');
    expect(defaultAppUrl('')).toBe('http://localhost:3000');
  });

  describe('toAppUrl', () => {
    // Dave's production deployment: output must be byte-identical to the
    // pre-configurable behaviour for every stored template value.
    it.each([
      ['/plex/movie/1', '/plex/movie/1'],
      ['/plex/{mediaRoute}/{mediaId}{episodePath}', '/plex/{mediaRoute}/{mediaId}{episodePath}'],
      ['/plex/requests', '/plex/requests'],
      ['/plex', '/plex/'],
      ['/plex/', '/plex/'],
      ['/requests', '/plex/requests'],
      ['plex/requests', '/plex/requests'],
      ['requests', '/plex/requests'],
      ['', '/plex/'],
      [undefined, '/plex/'],
      ['https://example.com/x', 'https://example.com/x'],
    ])('under /plex maps %p to %p', (input, expected) => {
      expect(toAppUrl(input, '/plex')).toBe(expected);
    });

    it.each([
      ['/plex/movie/1', '/movie/1'],
      ['/plex', '/'],
      ['/movie/1', '/movie/1'],
      ['/plexhub', '/plexhub'],
      ['/static/images/icons/plex-request-icon.png', '/static/images/icons/plex-request-icon.png'],
      ['', '/'],
    ])('at the root maps %p to %p', (input, expected) => {
      expect(toAppUrl(input, '')).toBe(expected);
    });

    it('re-homes legacy /plex values under a different sub-path', () => {
      expect(toAppUrl('/plex/movie/1', '/requests')).toBe('/requests/movie/1');
      expect(toAppUrl('/requests/movie/1', '/requests')).toBe('/requests/movie/1');
    });
  });
});
