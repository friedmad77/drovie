import { describe, it, expect } from 'vitest';
import { seasonRequestLabel, isSeasonFullyOnPlex } from '../seasonRequestLabel';

describe('seasonRequestLabel', () => {
  it('says "all" when every requestable episode is selected', () => {
    expect(seasonRequestLabel(10, 10)).toBe('+ Request all 10 episodes');
  });
  it('gives the count for a partial selection', () => {
    expect(seasonRequestLabel(3, 10)).toBe('+ Request 3 episodes');
  });
  it('uses the singular for one episode, even when it is the only one', () => {
    expect(seasonRequestLabel(1, 1)).toBe('+ Request 1 episode');
    expect(seasonRequestLabel(1, 5)).toBe('+ Request 1 episode');
  });
});

describe('isSeasonFullyOnPlex', () => {
  it('is true only when every episode is on Plex', () => {
    expect(isSeasonFullyOnPlex([{ isAvailableOnPlex: true }, { isAvailableOnPlex: true }])).toBe(true);
    expect(isSeasonFullyOnPlex([{ isAvailableOnPlex: true }, { isAvailableOnPlex: false }])).toBe(false);
  });
  it('is false while episodes are loading', () => {
    expect(isSeasonFullyOnPlex([])).toBe(false);
  });
});
