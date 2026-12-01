import { isPlausibleEmail, isUnderBaseUrl, stripTrailingSlashes, urlHostMatches } from '../safeText';

const LEGACY_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

describe('stripTrailingSlashes', () => {
  it.each([
    ['http://x:1/', 'http://x:1'],
    ['http://x:1///', 'http://x:1'],
    ['/', ''],
    ['', ''],
    ['/a/b', '/a/b'],
    ['//a//', '//a'],
  ])('%j -> %j', (input, expected) => {
    expect(stripTrailingSlashes(input)).toBe(expected);
    expect(stripTrailingSlashes(input)).toBe(input.replace(/\/+$/, ''));
  });

  it('is fast on many non-trailing slashes', () => {
    const evil = '/'.repeat(100_000) + 'x';
    const start = Date.now();
    expect(stripTrailingSlashes(evil)).toBe(evil);
    expect(Date.now() - start).toBeLessThan(100);
  });
});

describe('isPlausibleEmail', () => {
  it.each([
    'a@b.c', 'first.last@example.co.uk', 'a@b..c', 'a@b.c.', 'a@.b', 'a@b.', '@b.c', 'a@b',
    'a b@c.d', 'a@@b.c', 'a@b@c.d', '', 'a@.', 'a@..', 'a@x.y\n', 'x@y.z.w',
  ])('agrees with the old regex on %j', (input) => {
    expect(isPlausibleEmail(input)).toBe(LEGACY_EMAIL.test(input));
  });

  it('rejects non-strings', () => {
    expect(isPlausibleEmail(undefined)).toBe(false);
    expect(isPlausibleEmail(42)).toBe(false);
  });

  it('is fast on the input CodeQL names', () => {
    const evil = '!@!.' + '!.'.repeat(50_000);
    const start = Date.now();
    isPlausibleEmail(evil);
    expect(Date.now() - start).toBeLessThan(100);
  });
});

describe('urlHostMatches', () => {
  const tmdb = ['image.tmdb.org', 'themoviedb.org'];
  it('matches the host and its subdomains', () => {
    expect(urlHostMatches('https://image.tmdb.org/t/p/w500/x.jpg', tmdb)).toBe(true);
    expect(urlHostMatches('https://www.themoviedb.org/movie/1', tmdb)).toBe(true);
    expect(urlHostMatches('https://IMAGE.TMDB.ORG/x', tmdb)).toBe(true);
  });
  it('rejects the substring tricks', () => {
    expect(urlHostMatches('https://evil.test/?u=image.tmdb.org', tmdb)).toBe(false);
    expect(urlHostMatches('https://image.tmdb.org.evil.test/x', tmdb)).toBe(false);
    expect(urlHostMatches('https://notthemoviedb.org/x', tmdb)).toBe(false);
  });
  it('rejects empty and unparseable input', () => {
    expect(urlHostMatches(undefined, tmdb)).toBe(false);
    expect(urlHostMatches('', tmdb)).toBe(false);
    expect(urlHostMatches('/relative/path', tmdb)).toBe(false);
  });
});

describe('isUnderBaseUrl', () => {
  it('accepts URLs under the configured base', () => {
    expect(isUnderBaseUrl('http://jackett:9117/dl/x?jackett_apikey=k', 'http://jackett:9117')).toBe(true);
    expect(isUnderBaseUrl('http://jackett:9117/dl/x', 'http://jackett:9117/')).toBe(true);
    expect(isUnderBaseUrl('https://h/jackett/dl/x', 'https://h/jackett')).toBe(true);
  });
  it('rejects look-alike hosts, ports and sibling paths', () => {
    expect(isUnderBaseUrl('http://jackett:9117.evil.test/x', 'http://jackett:9117')).toBe(false);
    expect(isUnderBaseUrl('http://jackett:91170/x', 'http://jackett:9117')).toBe(false);
    expect(isUnderBaseUrl('https://h/jackett-evil/x', 'https://h/jackett')).toBe(false);
    expect(isUnderBaseUrl('http://jackett:9117@evil.test/x', 'http://jackett:9117')).toBe(false);
    expect(isUnderBaseUrl('not a url', 'http://jackett:9117')).toBe(false);
  });
});
