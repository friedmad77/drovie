/// <reference types="jest" />

/**
 * Regression tests for the hourly duplicate "Movie Available" notification loop.
 *
 * Production repro (request 760, "Kung Fu Hustle", tmdb 9470): the Plex library
 * has the film indexed under its Chinese original title 功夫. The rating-key
 * sync phase probed by title/year only, failed to match, and wrote
 * `plex_available = false` on a row that WAS on Plex. The scheduler's very next
 * step (`checkAndUpdateAllRequestsForStatuses(['acquiring'])`, whose query
 * carries the `OR (status='available' AND plex_available=false)` arm) then
 * probed by TMDB id, matched, and re-ran the guarded flip — sending the
 * requester a fresh push + email. 26 notifications, once an hour, until
 * auto-archiving happened to break the cycle.
 *
 * Two invariants keep that loop closed:
 *   1. This phase probes with the request's tmdb_id, so it shares one
 *      definition of "on Plex" with every other detector.
 *   2. A failed probe here is a no-op. This phase exists to POPULATE a missing
 *      rating key; it must never demote `plex_available` on a row it simply
 *      could not resolve.
 */

jest.mock('../plexService');
jest.mock('../plexSearchService');
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../admin/services/emailService');
jest.mock('../../../admin/services/apiResponseCacheService');
jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
    serviceDebug: jest.fn(),
  })),
}));

import { Pool } from 'pg';
import plexSearchService from '../plexSearchService';

const SETTINGS_ROWS = [
  { key: 'plex_auto_detection', value: 'true' },
  { key: 'plex_detection_interval_minutes', value: '60' },
  { key: 'plex_availability_batch_size', value: '20' },
  { key: 'plex_reverse_check_enabled', value: 'true' },
];

/** The production row, mid-loop: confirmed on Plex but with no rating key yet. */
const KUNG_FU_HUSTLE = {
  id: 760,
  tmdb_id: 9470,
  title: 'Kung Fu Hustle',
  year: 2004,
  status: 'available',
  user_id: 4,
  content_type: 'movie',
  username: 'dave',
  email: 'alice@example.com',
  plex_available: true,
  plex_movie_key: null,
};

describe('PlexAvailabilityService rating-key sync', () => {
  let service: any;
  let mockQuery: jest.MockedFunction<any>;
  let mockPool: jest.Mocked<Pool>;
  let freshPlexSearchService: typeof plexSearchService;

  /** Every UPDATE issued against `requests`, as [sql, params] pairs. */
  const requestUpdates = (): Array<[string, any[]]> =>
    mockQuery.mock.calls
      .filter(([sql]: [string]) => typeof sql === 'string' && /UPDATE\s+requests/i.test(sql))
      .map(([sql, params]: [string, any[]]) => [sql, params ?? []]);

  beforeEach(() => {
    mockPool = { query: jest.fn() } as any;
    mockQuery = mockPool.query as jest.MockedFunction<any>;

    mockQuery.mockImplementation(async (sql: string) => {
      if (typeof sql === 'string' && sql.includes('FROM settings')) {
        return { rows: SETTINGS_ROWS, rowCount: SETTINGS_ROWS.length };
      }
      // The rating-key sync selection.
      if (typeof sql === 'string' && sql.includes('plex_movie_key IS NULL')) {
        return { rows: [KUNG_FU_HUSTLE], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    jest.resetModules();
    const mod = require('../plexAvailabilityService');
    freshPlexSearchService = require('../plexSearchService').default;

    service = mod.initializePlexAvailabilityService(mockPool as Pool);
    // Collapse the inter-request rate-limit sleep; it is not under test.
    jest.spyOn(service, 'sleep').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('probes with the request tmdb_id so it agrees with the other detectors', async () => {
    (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
      isAvailable: false,
    });

    await service.checkAvailableRequestsForRatingKeys();

    expect(freshPlexSearchService.getMovieAvailabilityWithRatingKey).toHaveBeenCalledWith(
      'Kung Fu Hustle',
      2004,
      9470
    );
  });

  it('does not demote plex_available when the probe cannot resolve the movie', async () => {
    (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
      isAvailable: false,
    });

    await service.checkAvailableRequestsForRatingKeys();

    const demotions = requestUpdates().filter(
      ([sql, params]) => /plex_available/i.test(sql) && params.includes(false)
    );
    expect(demotions).toEqual([]);
  });

  it('does not erase an existing rating key when the probe cannot resolve the movie', async () => {
    (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
      isAvailable: false,
    });

    await service.checkAvailableRequestsForRatingKeys();

    const keyWipes = requestUpdates().filter(
      ([sql, params]) => /plex_movie_key\s*=\s*\$/i.test(sql) && params.includes(null)
    );
    expect(keyWipes).toEqual([]);
  });

  it('persists the rating key when the probe resolves the movie', async () => {
    (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
      isAvailable: true,
      ratingKey: '52954',
      libraryKey: '1',
    });

    await service.checkAvailableRequestsForRatingKeys();

    const persisted = requestUpdates().find(([, params]) => params.includes('52954'));
    expect(persisted).toBeDefined();
  });

  it('skips archived requests', async () => {
    (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
      isAvailable: false,
    });

    await service.checkAvailableRequestsForRatingKeys();

    const selection = mockQuery.mock.calls.find(
      ([sql]: [string]) => typeof sql === 'string' && sql.includes('plex_movie_key IS NULL')
    );
    expect(selection?.[0]).toMatch(/archived_at IS NULL/i);
  });
});
