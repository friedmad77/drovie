import { describe, it, expect } from 'vitest';
import { excludeRelatedTitles, mediaKey } from '../relatedShelfDedupe';

type Item = { id: number; kind: 'movie' | 'tv' };
const kindOf = (item: Item) => item.kind;

describe('excludeRelatedTitles', () => {
  const items: Item[] = [
    { id: 1, kind: 'movie' },
    { id: 2, kind: 'movie' },
    { id: 2, kind: 'tv' },
  ];

  it('drops movies that Related Movies shows', () => {
    expect(excludeRelatedTitles(items, [{ id: 1 }], kindOf)).toEqual([{ id: 2, kind: 'movie' }, { id: 2, kind: 'tv' }]);
  });

  it('keys on media type: a TV credit sharing an id with a related movie is kept', () => {
    expect(excludeRelatedTitles(items, [{ id: 2 }], kindOf)).toEqual([{ id: 1, kind: 'movie' }, { id: 2, kind: 'tv' }]);
  });

  it('filters nothing when related is absent, empty or failed', () => {
    expect(excludeRelatedTitles(items, null, kindOf)).toBe(items);
    expect(excludeRelatedTitles(items, undefined, kindOf)).toBe(items);
    expect(excludeRelatedTitles(items, [], kindOf)).toBe(items);
  });

  it('returns the same array when nothing matched', () => {
    expect(excludeRelatedTitles(items, [{ id: 99 }], kindOf)).toBe(items);
  });

  it('can empty the list entirely', () => {
    expect(excludeRelatedTitles([{ id: 1, kind: 'movie' as const }], [{ id: 1 }], kindOf)).toEqual([]);
  });

  it('builds distinct keys per media type', () => {
    expect(mediaKey('movie', 5)).not.toBe(mediaKey('tv', 5));
  });
});
