/// <reference types="jest" />

/**
 * The probe must distinguish "Plex says it isn't there" from "we never got to ask".
 *
 * Both used to return a bare `isAvailable: false`. That conflation is one level
 * below the hourly duplicate-notification loop: `plexAvailabilityService`'s
 * reverse-check phase treats a negative as evidence the movie was REMOVED from
 * Plex, so a single unreachable-Plex moment during a scheduler tick demotes
 * every available movie in the batch to 'wanted' with `plex_available = false`.
 * When Plex comes back the forward check re-flips them all and every requester
 * is re-notified — the same loop, triggered by an outage instead of a title
 * mismatch, and affecting the whole batch rather than one row.
 *
 * `probeFailed: true` means the result carries no information. Callers must not
 * write `plex_available = false` on it.
 */

jest.mock('../../../../shared/utils/configHelper');
jest.mock('../plexLibraryService');
jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../plexHttpClient', () => ({
  __esModule: true,
  plexFetch: jest.fn(),
  CircuitBreakerOpenError: class CircuitBreakerOpenError extends Error {},
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(), serviceDebug: jest.fn(),
  })),
}));

import plexSearchService from '../plexSearchService';
import configHelper from '../../../../shared/utils/configHelper';
import plexLibraryService from '../plexLibraryService';
import { pool } from '../../../../shared/database/db';

const mockConfig = configHelper as jest.Mocked<typeof configHelper>;
const mockLibraries = plexLibraryService as jest.Mocked<typeof plexLibraryService>;
const mockQuery = pool.query as unknown as jest.Mock;

const MOVIE_LIBRARY = { key: '1', title: 'Movies', type: 'movie' } as any;

describe('getMovieAvailabilityWithRatingKey probe failure reporting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Clear the cooldown left by any previous test.
    (plexSearchService as any).lastConnectionFailure = 0;
    mockConfig.getPlexServerUrl.mockResolvedValue('http://plex.local:32400');
    mockConfig.getPlexToken.mockResolvedValue('tok');
    mockLibraries.getLibraries.mockResolvedValue([MOVIE_LIBRARY]);
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  it('reports probeFailed when Plex is not configured', async () => {
    mockConfig.getPlexToken.mockResolvedValue(null);

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(false);
    expect(result.probeFailed).toBe(true);
  });

  it('reports probeFailed while the connection is cooling down', async () => {
    (plexSearchService as any).lastConnectionFailure = Date.now();

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(false);
    expect(result.probeFailed).toBe(true);
  });

  it('reports probeFailed when the library list cannot be fetched', async () => {
    mockLibraries.getLibraries.mockRejectedValue(new Error('fetch failed'));

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(false);
    expect(result.probeFailed).toBe(true);
  });

  it('reports probeFailed when there are no movie libraries to search', async () => {
    mockLibraries.getLibraries.mockResolvedValue([{ key: '2', title: 'Shows', type: 'show' } as any]);

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.probeFailed).toBe(true);
  });

  it('reports probeFailed when the synced-library lookup itself errors', async () => {
    mockQuery.mockRejectedValue(new Error('db offline'));

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(false);
    expect(result.probeFailed).toBe(true);
  });

  it('does NOT report probeFailed for an authoritative "not on Plex"', async () => {
    // Libraries enumerated, synced-library lookup ran and returned no row.
    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(false);
    expect(result.probeFailed).toBe(false);
  });

  it('reports probeFailed when ONE of several libraries could not be searched', async () => {
    // A negative is only authoritative if every library answered. With
    // "Movies" + "4K Movies", the library actually holding the film erroring
    // while the other cleanly reports "not found" must not read as a removal —
    // that is the original bug, just scoped to one library instead of all.
    mockLibraries.getLibraries.mockResolvedValue([
      MOVIE_LIBRARY,
      { key: '2', title: '4K Movies', type: 'movie' } as any,
    ]);
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })      // library 1 answers: not here
      .mockRejectedValueOnce(new Error('db offline'));       // library 2 never answers

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(false);
    expect(result.probeFailed).toBe(true);
  });

  it('does NOT report probeFailed when every library answers "not found"', async () => {
    mockLibraries.getLibraries.mockResolvedValue([
      MOVIE_LIBRARY,
      { key: '2', title: '4K Movies', type: 'movie' } as any,
    ]);
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 });

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.probeFailed).toBe(false);
  });

  it('reports a find even when another library errored', async () => {
    mockLibraries.getLibraries.mockResolvedValue([
      { key: '2', title: '4K Movies', type: 'movie' } as any,
      MOVIE_LIBRARY,
    ]);
    mockQuery
      .mockRejectedValueOnce(new Error('db offline'))
      .mockResolvedValueOnce({
        rows: [{ plex_rating_key: '52954', title: '功夫', year: 2004, imdb_id: null, added_at: null, updated_at: null }],
        rowCount: 1,
      });

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(true);
    expect(result.probeFailed).toBe(false);
  });

  it('does NOT report probeFailed when the movie is found', async () => {
    mockQuery.mockResolvedValue({
      rows: [{ plex_rating_key: '52954', title: '功夫', year: 2004, imdb_id: null, added_at: null, updated_at: null }],
      rowCount: 1,
    });

    const result = await plexSearchService.getMovieAvailabilityWithRatingKey('Kung Fu Hustle', 2004, 9470);

    expect(result.isAvailable).toBe(true);
    expect(result.ratingKey).toBe('52954');
    expect(result.probeFailed).toBe(false);
  });
});
