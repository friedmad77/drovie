/// <reference types="jest" />

/**
 * The GraphQL `popularPeople` query is the SECOND door to the same TMDB
 * amplification the REST route now gates.
 *
 * `/api/movies/person/popular` requires a token for any cache-bypassing form
 * (`?refresh=true`, `?page>1`) — but `getQualityPopularPeople` has two callers,
 * and this resolver takes an arbitrary `page` and `forceRefresh` straight from
 * query variables. Its only protection is a single `context.requireAuth()`
 * line. If that is ever dropped or moved below the fetch, the REST gate becomes
 * decoration: an anonymous caller walks pages 2..50 through GraphQL instead,
 * five TMDB requests apiece.
 */

import { personQueryResolvers } from '../person';
import type { GraphQLContext } from '../../context/types';
import { getQualityPopularPeople } from '../../../../features/movies/services/popularPeopleService';

jest.mock('../../../../features/movies/services/popularPeopleService', () => ({
  __esModule: true,
  getQualityPopularPeople: jest.fn(),
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

const mockGetPeople = getQualityPopularPeople as jest.MockedFunction<typeof getQualityPopularPeople>;

/** Minimal stand-in for GraphQLContext: requireAuth throws when unauthenticated. */
const contextFor = (authenticated: boolean) =>
  ({
    requireAuth: () => {
      if (!authenticated) throw new Error('Authentication required');
    },
  }) as unknown as GraphQLContext;

beforeEach(() => {
  mockGetPeople.mockResolvedValue([]);
});

describe('GraphQL popularPeople — auth', () => {
  it('refuses an unauthenticated query', async () => {
    await expect(
      personQueryResolvers.popularPeople({}, { page: 7 }, contextFor(false))
    ).rejects.toThrow();
  });

  it('does not reach TMDB when unauthenticated', async () => {
    // The load-bearing half: requireAuth must run BEFORE the fetch, or the
    // amplification happens anyway and only the response is withheld.
    await personQueryResolvers
      .popularPeople({}, { page: 7 }, contextFor(false))
      .catch(() => undefined);

    expect(mockGetPeople).not.toHaveBeenCalled();
  });

  it('serves an authenticated query', async () => {
    await expect(
      personQueryResolvers.popularPeople({}, { page: 7 }, contextFor(true))
    ).resolves.toEqual([]);
    expect(mockGetPeople).toHaveBeenCalledWith({ page: 7, forceRefresh: false });
  });
});
