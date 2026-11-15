import { describe, it, expect } from 'vitest';
import { shelfPage, shelvesForPage } from '../shelfPages';

describe('shelfPages', () => {
  it('puts personal shelves on Home and the catalog on Discover', () => {
    expect(shelfPage('for-you')).toBe('home');
    expect(shelfPage('recently-added-movies')).toBe('home');
    expect(shelfPage('featured-movies')).toBe('discover');
    expect(shelfPage('pinned-list-12')).toBe('discover');
    expect(shelfPage('pending-approvals')).toBe('queue');
    expect(shelfPage('something-new')).toBeNull();
  });

  it('keeps the stored order within each page', () => {
    const order = ['pending-approvals', 'user-requests', 'featured-movies', 'for-you', 'pinned-list-3', 'request-stats'];
    expect(shelvesForPage(order, 'home')).toEqual(['user-requests', 'for-you', 'request-stats']);
    expect(shelvesForPage(order, 'discover')).toEqual(['featured-movies', 'pinned-list-3']);
  });
});
