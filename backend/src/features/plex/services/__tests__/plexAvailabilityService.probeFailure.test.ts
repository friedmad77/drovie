/// <reference types="jest" />

/**
 * A failed probe must never be persisted as "not on Plex".
 *
 * The reverse-check phase reads `isAvailable: false` as "this movie was removed
 * from Plex" and demotes the row to `status='wanted', plex_available=false`.
 * Because the probe used to return a bare `false` when it couldn't reach Plex
 * at all, one unreachable-Plex moment during a scheduler tick would demote
 * every available movie in the batch — and the forward check would re-flip and
 * re-notify all of them once Plex came back. Same duplicate-notification loop
 * as the original incident, triggered by an outage, at batch scale.
 */

jest.mock('../plexService');
jest.mock('../plexSearchService');
jest.mock('../../../admin/services/settingsService');
jest.mock('../../../admin/services/emailService');
jest.mock('../../../admin/services/apiResponseCacheService');
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../requests/services/availabilityCheckService', () => ({
  __esModule: true,
  createAvailabilityCheckService: jest.fn(() => ({
    updateRequestToAvailable: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: jest.fn(() => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(), serviceDebug: jest.fn(),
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

const AVAILABLE_MOVIE = {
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
};

const WANTED_MOVIE = { ...AVAILABLE_MOVIE, id: 761, status: 'wanted', plex_available: false };

describe('PlexAvailabilityService probe-failure handling', () => {
  let service: any;
  let mockQuery: jest.MockedFunction<any>;
  let freshPlexSearchService: typeof plexSearchService;

  const requestWrites = (): Array<[string, any[]]> =>
    mockQuery.mock.calls
      .filter(([sql]: [string]) => typeof sql === 'string' && /UPDATE\s+requests/i.test(sql))
      .map(([sql, params]: [string, any[]]) => [sql, params ?? []]);

  const setupPool = (selectionRows: any[], selectionMatcher: (sql: string) => boolean) => {
    const pool = { query: jest.fn() } as any;
    mockQuery = pool.query;
    mockQuery.mockImplementation(async (sql: string) => {
      if (typeof sql === 'string' && sql.includes('FROM settings')) {
        return { rows: SETTINGS_ROWS, rowCount: SETTINGS_ROWS.length };
      }
      if (typeof sql === 'string' && selectionMatcher(sql)) {
        return { rows: selectionRows, rowCount: selectionRows.length };
      }
      return { rows: [], rowCount: 0 };
    });
    return pool as Pool;
  };

  beforeEach(() => {
    jest.resetModules();
    freshPlexSearchService = require('../plexSearchService').default;
  });

  afterEach(() => jest.clearAllMocks());

  const buildService = (pool: Pool) => {
    const mod = require('../plexAvailabilityService');
    const s = mod.initializePlexAvailabilityService(pool);
    jest.spyOn(s, 'sleep').mockResolvedValue(undefined);
    return s;
  };

  describe('reverse check (available -> wanted)', () => {
    it('does not demote or transition when the probe could not reach Plex', async () => {
      const pool = setupPool([AVAILABLE_MOVIE], sql => sql.includes('r.plex_available = true') && !sql.includes('plex_movie_key IS NULL'));
      (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
        isAvailable: false,
        probeFailed: true,
      });

      service = buildService(pool);
      await service.checkAvailableRequestsForRemoval();

      // No write may claim the movie is gone.
      const demotions = requestWrites().filter(
        ([sql, params]) => /plex_available/i.test(sql) && params.includes(false)
      );
      expect(demotions).toEqual([]);

      const transitions = requestWrites().filter(([, params]) => params.includes('wanted'));
      expect(transitions).toEqual([]);
    });

    it('still demotes on an authoritative "removed from Plex"', async () => {
      const pool = setupPool([AVAILABLE_MOVIE], sql => sql.includes('r.plex_available = true') && !sql.includes('plex_movie_key IS NULL'));
      (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
        isAvailable: false,
        probeFailed: false,
      });

      service = buildService(pool);
      await service.checkAvailableRequestsForRemoval();

      const transitions = requestWrites().filter(([, params]) => params.includes('wanted'));
      expect(transitions.length).toBe(1);
    });
  });

  describe('forward check negative branch', () => {
    it('does not persist a negative when the probe could not reach Plex', async () => {
      // Routed on `r.plex_last_checked` (present in both the WHERE cutoff and
      // ORDER BY of the forward-check query only, among the queries this file
      // mocks) rather than the status list — the status list is expected to
      // change (e.g. gaining 'acquiring') and a routing key coupled to it
      // breaks this test for reasons unrelated to what it actually asserts.
      const pool = setupPool([WANTED_MOVIE], sql => sql.includes('r.plex_last_checked'));
      (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
        isAvailable: false,
        probeFailed: true,
      });

      service = buildService(pool);
      await service.checkPendingRequestsForAvailability();

      const availabilityWrites = requestWrites().filter(([sql]) => /plex_available\s*=\s*\$/i.test(sql));
      expect(availabilityWrites).toEqual([]);
    });

    it('persists the negative when Plex authoritatively answers', async () => {
      // Same discriminator as above, deliberately not the status list — see
      // that comment.
      const pool = setupPool([WANTED_MOVIE], sql => sql.includes('r.plex_last_checked'));
      (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
        isAvailable: false,
        probeFailed: false,
      });

      service = buildService(pool);
      await service.checkPendingRequestsForAvailability();

      const availabilityWrites = requestWrites().filter(([sql]) => /plex_available\s*=\s*\$/i.test(sql));
      expect(availabilityWrites.length).toBe(1);
    });
  });

  describe('manualCheck', () => {
    it('does not demote a live row when an admin refreshes during a Plex outage', async () => {
      const pool = setupPool([AVAILABLE_MOVIE], sql => sql.includes('WHERE r.id = $1'));
      (freshPlexSearchService.getMovieAvailabilityWithRatingKey as jest.Mock).mockResolvedValue({
        isAvailable: false,
        probeFailed: true,
      });

      service = buildService(pool);
      await service.manualCheck(760);

      const demotions = requestWrites().filter(
        ([sql, params]) => /plex_available/i.test(sql) && params.includes(false)
      );
      expect(demotions).toEqual([]);
    });
  });
});
