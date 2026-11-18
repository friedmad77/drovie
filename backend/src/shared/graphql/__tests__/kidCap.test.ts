/**
 * Kid accounts on GraphQL (PLX-399 L2): browse queries are filtered by the
 * viewer's cap, title queries above it are refused, and an unreadable cap
 * refuses rather than serving everything.
 */
const mockQuery = jest.fn();
jest.mock('../../database/db', () => ({ pool: { query: (...args: unknown[]) => mockQuery(...args) } }));
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

const ratings = new Map<string, string>([['movie-1', 'PG'], ['movie-2', 'R'], ['tv-3', 'TV-Y'], ['tv-4', 'TV-MA']]);
jest.mock('../../../features/parental/contentRatingService', () => ({
  refKey: (ref: { mediaType: string; tmdbId: number }) => `${ref.mediaType}-${ref.tmdbId}`,
  getContentRatings: async (refs: Array<{ mediaType: string; tmdbId: number }>) => {
    const out = new Map<string, string>();
    for (const r of refs) {
      const key = `${r.mediaType}-${r.tmdbId}`;
      if (ratings.has(key)) out.set(key, ratings.get(key)!);
    }
    return out;
  },
}));

import { withKidCap } from '../kidCap';
import { forgetViewerCap } from '../../../features/parental';
import type { GraphQLContext } from '../context/types';

const ctx = (id: number) => ({ user: { id } }) as unknown as GraphQLContext;

function asKid() {
  mockQuery.mockResolvedValue({ rows: [{ is_admin: false, max_content_rating: 'PG' }] });
}

describe('withKidCap', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    forgetViewerCap(5);
  });

  type R = (parent: unknown, args: Record<string, unknown>, context: GraphQLContext, info: unknown) => Promise<unknown>;
  const query = withKidCap<Record<string, R>>({
    searchMovies: async () => ({ results: [{ id: 1, title: 'Fine', genreIds: [99] }, { id: 2, title: 'Too old' }], page: 1 }),
    relatedTVShows: async () => [{ id: 3, name: 'Kids' }, { id: 4, name: 'Adults' }],
    personEnrichedCredits: async () => ({ cast: [{ id: 1, mediaType: 'movie' }, { id: 4, mediaType: 'tv' }] }),
    movie: async (_p: unknown, a: Record<string, unknown>) => ({ id: a.id, title: 'x' }),
    health: async () => ({ status: 'ok' }),
  });

  it('drops titles above the cap from typed lists and mixed credits', async () => {
    asKid();
    await expect(query.searchMovies(null, {}, ctx(5), null)).resolves.toEqual({ results: [{ id: 1, title: 'Fine', genreIds: [99] }], page: 1 });
    await expect(query.relatedTVShows(null, {}, ctx(5), null)).resolves.toEqual([{ id: 3, name: 'Kids' }]);
    await expect(query.personEnrichedCredits(null, {}, ctx(5), null)).resolves.toEqual({ cast: [{ id: 1, mediaType: 'movie' }] });
  });

  it('refuses a title page above the cap', async () => {
    asKid();
    await expect(query.movie(null, { id: 2 }, ctx(5), null)).rejects.toMatchObject({ extensions: { code: 'CONTENT_RATING_RESTRICTED' } });
    await expect(query.movie(null, { id: 1 }, ctx(5), null)).resolves.toEqual({ id: 1, title: 'x' });
  });

  it('leaves uncapped accounts and other queries alone', async () => {
    mockQuery.mockResolvedValue({ rows: [{ is_admin: false, max_content_rating: null }] });
    await expect(query.relatedTVShows(null, {}, ctx(5), null)).resolves.toHaveLength(2);
    await expect(query.health(null, {}, ctx(5), null)).resolves.toEqual({ status: 'ok' });
  });

  it('fails closed when the cap cannot be read', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    await expect(query.searchMovies(null, {}, ctx(5), null)).rejects.toMatchObject({ extensions: { code: 'SERVICE_UNAVAILABLE' } });
  });
});
