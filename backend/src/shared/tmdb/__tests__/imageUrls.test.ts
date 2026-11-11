import { posterUrl, backdropUrl, profileUrl } from '../imageUrls';

describe('posterUrl', () => {
  it('returns w500 URL by default', () => {
    expect(posterUrl('/abc123.jpg')).toBe('https://image.tmdb.org/t/p/w500/abc123.jpg');
  });

  it('honors an explicit size', () => {
    expect(posterUrl('/abc.jpg', 'w300')).toBe('https://image.tmdb.org/t/p/w300/abc.jpg');
    expect(posterUrl('/abc.jpg', 'original')).toBe('https://image.tmdb.org/t/p/original/abc.jpg');
  });

  it('returns undefined when path is null, undefined, or empty', () => {
    expect(posterUrl(null)).toBeUndefined();
    expect(posterUrl(undefined)).toBeUndefined();
    expect(posterUrl('')).toBeUndefined();
  });
});

describe('backdropUrl', () => {
  it('returns original-size URL by default', () => {
    expect(backdropUrl('/back.jpg')).toBe('https://image.tmdb.org/t/p/original/back.jpg');
  });

  it('honors an explicit size', () => {
    expect(backdropUrl('/back.jpg', 'w1280')).toBe('https://image.tmdb.org/t/p/w1280/back.jpg');
    expect(backdropUrl('/back.jpg', 'w780')).toBe('https://image.tmdb.org/t/p/w780/back.jpg');
  });

  it('returns undefined when path is null, undefined, or empty', () => {
    expect(backdropUrl(null)).toBeUndefined();
    expect(backdropUrl(undefined)).toBeUndefined();
    expect(backdropUrl('')).toBeUndefined();
  });
});

describe('profileUrl', () => {
  it('returns w185 URL by default', () => {
    expect(profileUrl('/p.jpg')).toBe('https://image.tmdb.org/t/p/w185/p.jpg');
  });

  it('honors an explicit size', () => {
    expect(profileUrl('/p.jpg', 'w45')).toBe('https://image.tmdb.org/t/p/w45/p.jpg');
    expect(profileUrl('/p.jpg', 'h632')).toBe('https://image.tmdb.org/t/p/h632/p.jpg');
  });

  it('returns undefined when path is null, undefined, or empty', () => {
    expect(profileUrl(null)).toBeUndefined();
    expect(profileUrl(undefined)).toBeUndefined();
    expect(profileUrl('')).toBeUndefined();
  });
});
