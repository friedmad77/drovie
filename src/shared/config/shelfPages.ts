/**
 * Which web page each shelf lives on (web IA "Option A", Nov 2026).
 *
 * Home is yours: your requests, your Plex library, and recommendations picked for you.
 * Discover is the catalog: trending, in theaters, streaming, people and curated lists.
 *
 * `homepage_section_order` stays one list for both pages; each page renders its own
 * shelves in that order. The iOS app reads the same list but only acts on catalog ids
 * and pinned lists, so where a Home shelf sits in the list never affects iOS.
 */
export type ShelfPage = 'home' | 'discover' | 'queue';

export const HOME_SHELVES = [
  'user-requests',
  'continue-watching',
  'for-you',
  'recently-added-tv',
  'recently-added-movies',
  'request-stats',
] as const;

export const DISCOVER_SHELVES = [
  'featured-movies',
  'featured-tv',
  'popular-people',
  'in-theaters',
  'streaming-movies',
  'streaming-tv',
  'curated-lists-promo',
] as const;

/** Admin work that moved to Requests › Queue. Kept in the stored order for older clients. */
export const QUEUE_SHELVES = ['pending-approvals', 'ready-for-download'] as const;

export const isPinnedListShelf = (id: string) => id.startsWith('pinned-list-');

export function shelfPage(id: string): ShelfPage | null {
  if ((HOME_SHELVES as readonly string[]).includes(id)) return 'home';
  if ((DISCOVER_SHELVES as readonly string[]).includes(id) || isPinnedListShelf(id)) return 'discover';
  if ((QUEUE_SHELVES as readonly string[]).includes(id)) return 'queue';
  return null;
}

/** The stored order, narrowed to one page's shelves. */
export const shelvesForPage = (order: string[], page: ShelfPage) => order.filter(id => shelfPage(id) === page);
