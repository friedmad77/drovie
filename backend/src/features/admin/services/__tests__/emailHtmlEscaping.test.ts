import { escapeHtml, htmlSafeEmailData } from '../emailService';

describe('escapeHtml (F-8 email HTML injection)', () => {
  it('escapes the HTML-significant characters', () => {
    expect(escapeHtml(`<img src=x onerror="alert(1)">`)).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'
    );
    expect(escapeHtml(`Tom & Jerry's <b>`)).toBe('Tom &amp; Jerry&#39;s &lt;b&gt;');
  });

  it('leaves benign text unchanged', () => {
    expect(escapeHtml('The Matrix (1999)')).toBe('The Matrix (1999)');
  });
});

describe('htmlSafeEmailData', () => {
  it('escapes free-text fields but leaves URL/number fields intact', () => {
    const data = {
      movieTitle: '<script>alert(1)</script>',
      movieOverview: 'A & B <i>',
      toName: '"><svg onload=alert(1)>',
      movieGenres: ['Sci-Fi <x>', 'Action'],
      // must NOT be escaped (would break the link / value)
      plexUrl: 'https://plex.example/web?token=a&b=c',
      moviePoster: 'https://img.example/p.jpg?a=1&b=2',
      movieRating: 8.5,
    };
    const safe = htmlSafeEmailData(data);

    expect(safe.movieTitle).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(safe.movieOverview).toBe('A &amp; B &lt;i&gt;');
    expect(safe.toName).toBe('&quot;&gt;&lt;svg onload=alert(1)&gt;');
    expect(safe.movieGenres).toEqual(['Sci-Fi &lt;x&gt;', 'Action']);

    // URLs and numbers untouched (no &amp; in query strings)
    expect(safe.plexUrl).toBe('https://plex.example/web?token=a&b=c');
    expect(safe.moviePoster).toBe('https://img.example/p.jpg?a=1&b=2');
    expect(safe.movieRating).toBe(8.5);
  });

  it('handles missing/undefined fields without throwing', () => {
    expect(() => htmlSafeEmailData({})).not.toThrow();
    expect(htmlSafeEmailData({ toName: undefined }).toName).toBeUndefined();
  });
});
