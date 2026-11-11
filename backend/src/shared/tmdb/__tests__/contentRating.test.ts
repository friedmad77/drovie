import { extractUSContentRating } from '../contentRating';

const us = (...certs: string[]) => ({
  results: [
    { iso_3166_1: 'GB', release_dates: [{ certification: '15' }] },
    { iso_3166_1: 'US', release_dates: certs.map((certification) => ({ certification })) },
  ],
});

describe('extractUSContentRating', () => {
  it('returns the US certification', () => {
    expect(extractUSContentRating(us('PG-13'))).toBe('PG-13');
  });

  it('ignores non-US regions', () => {
    expect(
      extractUSContentRating({
        results: [{ iso_3166_1: 'GB', release_dates: [{ certification: '15' }] }],
      })
    ).toBeUndefined();
  });

  // The behaviour that distinguishes this from a naive `release_dates[0]`:
  // TMDB commonly lists theatrical/digital/physical US releases where only
  // some carry a certification.
  it('skips uncertified US entries and returns the first certified one', () => {
    expect(extractUSContentRating(us('', 'R'))).toBe('R');
    expect(extractUSContentRating(us('   ', 'NC-17'))).toBe('NC-17');
  });

  it('returns undefined when no US entry is certified', () => {
    expect(extractUSContentRating(us('', '   '))).toBeUndefined();
  });

  it('returns undefined for empty, missing, or absent payloads', () => {
    expect(extractUSContentRating({})).toBeUndefined();
    expect(extractUSContentRating({ results: [] })).toBeUndefined();
    expect(
      extractUSContentRating({ results: [{ iso_3166_1: 'US', release_dates: [] }] })
    ).toBeUndefined();
  });
});
