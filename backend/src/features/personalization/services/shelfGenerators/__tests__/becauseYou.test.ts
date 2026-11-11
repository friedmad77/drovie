/// <reference types="jest" />

import { pickWatchedSeed, pickLikedSeed, pickRequestedSeed, pickWatchedTvSeed } from '../becauseYou';
import { SeedTitle, TasteSignalKind, TasteVector } from '../../../types';

function makeSeed(tmdbId: number, kinds: TasteSignalKind[], weight: number): SeedTitle {
  return { tmdbId, mediaType: 'movie', weight, kinds };
}

function makeVector(positiveTitles: SeedTitle[]): TasteVector {
  return {
    genreScores: new Map(),
    positiveTitles,
    negativeTitles: [],
    totalSignals: positiveTitles.length,
    mutedGenreIds: new Set<number>(),
    boostedGenreIds: new Set<number>(),
    personalizationEnabled: true,
  };
}

describe('pickWatchedSeed', () => {
  it('returns the top-weighted title whose kinds include watched', () => {
    const v = makeVector([
      makeSeed(100, ['requested'], 5.0),            // highest weight but wrong kind
      makeSeed(200, ['watched', 'like'], 3.0),      // match (watched present)
      makeSeed(300, ['like'], 2.0),
    ]);
    expect(pickWatchedSeed(v)?.tmdbId).toBe(200);
  });

  it('returns null when no positive title has a watched signal', () => {
    const v = makeVector([
      makeSeed(100, ['requested'], 5.0),
      makeSeed(150, ['like'], 4.0),
      makeSeed(200, ['watchlist_add'], 3.0),
    ]);
    expect(pickWatchedSeed(v)).toBeNull();
  });

  it('skips tmdbIds in the avoid set', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 5.0),
      makeSeed(200, ['watched'], 3.0),
    ]);
    expect(pickWatchedSeed(v, new Set([100]))?.tmdbId).toBe(200);
  });

  it('skips TV-media titles', () => {
    const v = makeVector([
      { tmdbId: 100, mediaType: 'tv', weight: 5.0, kinds: ['watched'] },
      makeSeed(200, ['watched'], 3.0),
    ]);
    expect(pickWatchedSeed(v)?.tmdbId).toBe(200);
  });
});

describe('pickLikedSeed', () => {
  it('returns the top-weighted title whose kinds include like', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 5.0),
      makeSeed(200, ['like'], 3.0),
      makeSeed(300, ['requested'], 2.0),
    ]);
    expect(pickLikedSeed(v)?.tmdbId).toBe(200);
  });

  it('returns null when no positive title has a like signal', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 5.0),
      makeSeed(200, ['requested'], 3.0),
    ]);
    expect(pickLikedSeed(v)).toBeNull();
  });
});

describe('pickWatchedTvSeed', () => {
  it('returns the top-weighted TV seed with a watched signal', () => {
    const v = makeVector([
      { tmdbId: 100, mediaType: 'movie', weight: 10.0, kinds: ['watched'] }, // wrong media type
      { tmdbId: 500, mediaType: 'tv', weight: 3.0, kinds: ['watched'] },     // match
      { tmdbId: 600, mediaType: 'tv', weight: 2.0, kinds: ['requested'] },   // wrong kind
    ]);
    expect(pickWatchedTvSeed(v)?.tmdbId).toBe(500);
  });

  it('returns null when the user has no TV watched/like signals', () => {
    const v = makeVector([
      { tmdbId: 100, mediaType: 'movie', weight: 5.0, kinds: ['watched'] },
      { tmdbId: 500, mediaType: 'tv', weight: 3.0, kinds: ['requested'] },
    ]);
    expect(pickWatchedTvSeed(v)).toBeNull();
  });
});

describe('pickRequestedSeed', () => {
  it('returns the top-weighted title whose kinds include requested or watchlist_add', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 5.0),              // wrong kind
      makeSeed(200, ['requested'], 3.0),            // match
      makeSeed(300, ['watchlist_add'], 2.0),
    ]);
    // Pin dayIndex=0 so the rotation lands on the top-weighted candidate.
    expect(pickRequestedSeed(v, new Set(), 0)?.tmdbId).toBe(200);
  });

  it('treats watchlist_add as a valid requested-style seed', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 5.0),
      makeSeed(200, ['watchlist_add'], 3.0),
    ]);
    expect(pickRequestedSeed(v)?.tmdbId).toBe(200);
  });

  it('returns null when no positive title has a requested/watchlist signal', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 5.0),
      makeSeed(200, ['like'], 3.0),
    ]);
    expect(pickRequestedSeed(v)).toBeNull();
  });

  it('skips the watched-seed tmdbId so the two shelves never collide', () => {
    // A power user who both requested AND watched the same top title would
    // otherwise produce two shelves labeled around the same movie.
    const v = makeVector([
      makeSeed(100, ['watched', 'requested'], 5.0),
      makeSeed(200, ['requested'], 3.0),
    ]);
    expect(pickRequestedSeed(v, new Set([100]))?.tmdbId).toBe(200);
  });
});

describe('seed rotation', () => {
  // With multiple matching candidates, pickSeed rotates daily so users see
  // a fresh "Because you watched X" over time. Same dayIndex → same seed.
  it('rotates the watched seed across days through up to 5 candidates', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 10.0),
      makeSeed(200, ['watched'], 9.0),
      makeSeed(300, ['watched'], 8.0),
      makeSeed(400, ['watched'], 7.0),
      makeSeed(500, ['watched'], 6.0),
      makeSeed(600, ['watched'], 5.0),  // beyond the rotation top-N
    ]);
    expect(pickWatchedSeed(v, new Set(), 0)?.tmdbId).toBe(100);
    expect(pickWatchedSeed(v, new Set(), 1)?.tmdbId).toBe(200);
    expect(pickWatchedSeed(v, new Set(), 4)?.tmdbId).toBe(500);
    // Day 5 wraps back to the top — the 6th seed is never reached.
    expect(pickWatchedSeed(v, new Set(), 5)?.tmdbId).toBe(100);
  });

  it('returns the same seed for the same dayIndex (cache stability)', () => {
    const v = makeVector([
      makeSeed(100, ['watched'], 10.0),
      makeSeed(200, ['watched'], 9.0),
      makeSeed(300, ['watched'], 8.0),
    ]);
    const a = pickWatchedSeed(v, new Set(), 12345)?.tmdbId;
    const b = pickWatchedSeed(v, new Set(), 12345)?.tmdbId;
    expect(a).toBe(b);
  });

  it('does not rotate when only one candidate matches', () => {
    const v = makeVector([
      makeSeed(100, ['requested'], 5.0),
      makeSeed(200, ['watched'], 3.0),    // only watched candidate
      makeSeed(300, ['like'], 2.0),
    ]);
    expect(pickWatchedSeed(v, new Set(), 0)?.tmdbId).toBe(200);
    expect(pickWatchedSeed(v, new Set(), 7)?.tmdbId).toBe(200);
  });
});
