/// <reference types="jest" />

import { rerankByVector, scoreItemByVector } from '../scoring';
import { TasteVector } from '../../../types';

function vector(overrides: Partial<TasteVector> = {}): TasteVector {
  return {
    genreScores: new Map(),
    positiveTitles: [],
    negativeTitles: [],
    totalSignals: 0,
    mutedGenreIds: new Set<number>(),
    boostedGenreIds: new Set<number>(),
    personalizationEnabled: true,
    ...overrides,
  };
}

describe('scoreItemByVector', () => {
  it('sums vector genre scores for every matching genre', () => {
    const v = vector({ genreScores: new Map([[28, 3], [878, 2]]) });
    expect(scoreItemByVector({ genre_ids: [28, 878] }, v)).toBeCloseTo(5, 5);
  });

  it('returns -Infinity when any genre is muted', () => {
    const v = vector({ genreScores: new Map([[28, 3]]), mutedGenreIds: new Set([27]) });
    expect(scoreItemByVector({ genre_ids: [28, 27] }, v)).toBe(-Infinity);
  });

  it('adds a tiny popularity tiebreaker for zero-score items', () => {
    const v = vector();
    const scoreA = scoreItemByVector({ genre_ids: [28], popularity: 100 }, v);
    const scoreB = scoreItemByVector({ genre_ids: [28], popularity: 50 }, v);
    expect(scoreA).toBeGreaterThan(scoreB);
    // Popularity kicker is tiny — 100 points is 0.01 in score terms.
    expect(scoreA - scoreB).toBeCloseTo(0.005, 3);
  });
});

describe('rerankByVector', () => {
  it('sorts by vector score descending', () => {
    const v = vector({ genreScores: new Map([[28, 5], [18, 1]]) });
    const items = [
      { id: 1, genre_ids: [18] },              // score 1
      { id: 2, genre_ids: [28] },              // score 5
      { id: 3, genre_ids: [28, 18] },          // score 6
    ];
    expect(rerankByVector(items, v).map(i => i.id)).toEqual([3, 2, 1]);
  });

  it('drops muted-genre items entirely', () => {
    const v = vector({ mutedGenreIds: new Set([27]) });
    const items = [
      { id: 1, genre_ids: [28] },
      { id: 2, genre_ids: [27] }, // muted → dropped
      { id: 3, genre_ids: [18] },
    ];
    expect(rerankByVector(items, v).map(i => i.id)).toEqual([1, 3]);
  });

  it('preserves input order for zero-score ties (cold-vector fallback)', () => {
    // Empty vector: every item scores 0. Original order must survive so
    // upstream intent (TMDB similarity, popularity) still wins.
    const v = vector();
    const items = [
      { id: 5, genre_ids: [] },
      { id: 1, genre_ids: [] },
      { id: 9, genre_ids: [] },
      { id: 3, genre_ids: [] },
    ];
    expect(rerankByVector(items, v).map(i => i.id)).toEqual([5, 1, 9, 3]);
  });

  it('treats items without genre_ids as score 0 + popularity kicker', () => {
    const v = vector({ genreScores: new Map([[28, 10]]) });
    const items = [
      { id: 1, genre_ids: [] },                     // no matches → 0
      { id: 2, genre_ids: [28] },                   // 10
      { id: 3, genre_ids: [], popularity: 10000 },  // 0 + tiny
    ];
    const result = rerankByVector(items, v).map(i => i.id);
    expect(result[0]).toBe(2);                     // genre match wins
    // Remaining two: item 3 has popularity, item 1 doesn't — item 3 first.
    expect(result.slice(1)).toEqual([3, 1]);
  });
});
