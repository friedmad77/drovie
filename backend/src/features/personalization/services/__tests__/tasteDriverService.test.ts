import tasteDriverService from '../tasteDriverService';
import { TasteVector } from '../../types';

const vector = (over: Partial<TasteVector> = {}): TasteVector => ({
  genreScores: new Map(),
  positiveTitles: [],
  negativeTitles: [],
  totalSignals: 10,
  mutedGenreIds: new Set(),
  boostedGenreIds: new Set(),
  personalizationEnabled: true,
  ...over,
});

describe('tasteDriverService.build', () => {
  it('names the top three positively-scoring genres', () => {
    const line = tasteDriverService.build(vector({
      genreScores: new Map([[28, 9], [53, 7], [18, 5], [27, 1]]),
    }));
    expect(line).toBe('These picks lean Action, Thriller, and Drama.');
  });

  it('reads correctly with two genres and with one', () => {
    expect(tasteDriverService.build(vector({ genreScores: new Map([[28, 9], [53, 7]]) })))
      .toBe('These picks lean Action and Thriller.');
    expect(tasteDriverService.build(vector({ genreScores: new Map([[27, 4]]) })))
      .toBe('These picks lean Horror.');
  });

  it('ignores genres with zero or negative scores', () => {
    const line = tasteDriverService.build(vector({
      genreScores: new Map([[28, 9], [53, 0], [18, -4]]),
    }));
    expect(line).toBe('These picks lean Action.');
  });

  it('returns null when there is nothing concrete to point at', () => {
    expect(tasteDriverService.build(vector({ totalSignals: 0 }))).toBeNull();
    expect(tasteDriverService.build(vector({ personalizationEnabled: false }))).toBeNull();
    expect(tasteDriverService.build(vector({ genreScores: new Map([[18, -2]]) }))).toBeNull();
  });

  it('folds TV genre ids onto their movie equivalent instead of listing both', () => {
    // 28 Action + 10759 Action & Adventure collapse to one label with a summed
    // score, so the sentence spends its three slots on three distinct concepts.
    const line = tasteDriverService.build(vector({
      genreScores: new Map([[10759, 6], [28, 5], [878, 4], [10765, 3], [18, 2]]),
    }));
    expect(line).toBe('These picks lean Action, Science Fiction, and Drama.');
  });

  it('ignores TV buckets that are formats rather than genres', () => {
    const line = tasteDriverService.build(vector({
      genreScores: new Map([[10763, 20], [10767, 15], [10770, 12], [27, 1]]),
    }));
    expect(line).toBe('These picks lean Horror.');
  });

  it('drops ids missing from the genre map rather than printing a placeholder', () => {
    const line = tasteDriverService.build(vector({
      genreScores: new Map([[999999, 12], [28, 9]]),
    }));
    expect(line).toBe('These picks lean Action.');
  });
});
