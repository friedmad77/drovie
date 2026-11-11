/// <reference types="jest" />

// Integration-style test: PlexAvailabilityService.manualCheck driving the REAL
// AvailabilityCheckService (not a mock), so the atomic notification guard runs
// against a pool that reflects the interleaved writes. This is the coverage the
// unit test can't provide — it's what would have caught the self-race where
// checkMovieAvailability pre-stamped plex_available and silenced the push.

jest.mock('../plexSearchService', () => ({
  __esModule: true,
  default: {
    getMovieAvailabilityWithRatingKey: jest.fn(),
  },
}));

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn().mockResolvedValue(undefined) },
}));

// Leaf notification/cache deps of the REAL AvailabilityCheckService.
jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: { sendMovieAvailableEmail: jest.fn(), sendTVShowAvailableEmail: jest.fn() },
}));

jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: { sendMediaAvailableNotification: jest.fn().mockResolvedValue(undefined), wasMediaAvailableRecentlySent: jest.fn().mockResolvedValue(false) },
}));

jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: { getMovieImages: jest.fn().mockResolvedValue(null) },
}));

jest.mock('../../../admin/services/apiResponseCacheService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    invalidateCache: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));

jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({
  __esModule: true,
  default: { invalidateTVShow: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../../../requests/services/followNotifier', () => ({
  __esModule: true,
  notifyShowFollowers: jest.fn().mockResolvedValue(undefined),
  notifyMovieFollowers: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../notifications/services/notificationLogService', () => ({
  __esModule: true,
  default: { logNotification: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(), serviceDebug: jest.fn(),
  }),
}));

import { Pool } from 'pg';
import plexSearchService from '../plexSearchService';
import pushNotificationService from '../../../external-services/services/pushNotificationService';
import { sseManager } from '../../../../shared/services/sseManager';
import PlexAvailabilityService from '../plexAvailabilityService';

const mockPlex = plexSearchService as jest.Mocked<typeof plexSearchService>;
const mockPush = pushNotificationService as jest.Mocked<typeof pushNotificationService>;
const mockSse = sseManager as jest.Mocked<typeof sseManager>;

/**
 * A stateful fake pool holding one request row. It honours the atomic guard's
 * `IS DISTINCT FROM` predicate so repeated flips behave like real Postgres.
 */
function statefulPool(initial: Record<string, unknown>) {
  const row = { ...initial };
  const query = jest.fn(async (sql: string, params?: unknown[]) => {
    // manualCheck's row fetch
    if (sql.includes('FROM requests r') && sql.includes('WHERE r.id = $1')) {
      return { rows: [{ ...row }], rowCount: 1 };
    }
    // The guarded flip in updateRequestToAvailable
    if (sql.includes('UPDATE requests') && sql.includes('IS DISTINCT FROM')) {
      const guardPasses = row.status !== 'available' || row.plex_available !== true;
      if (!guardPasses) return { rows: [], rowCount: 0 };
      row.status = 'available';
      row.plex_available = true;
      return { rows: [{ id: String(row.id) }], rowCount: 1 };
    }
    // updatePlexAvailability — the unguarded persist (distinctively
    // plex_last_checked). The old buggy manualCheck ran this BEFORE the guarded
    // flip, setting plex_available true and thereby making the guard above a
    // no-op. Modelling it faithfully is what makes this test fail against that
    // regression and pass against the read-only-probe fix.
    //
    // Honour the *bound* boolean rather than assuming true: the forward-check's
    // negative branch calls this with false, and hardcoding true here would
    // mask a real regression in that path.
    if (sql.includes('UPDATE requests') && sql.includes('plex_available = $1')) {
      row.plex_available = params?.[0] === true;
      return { rows: [], rowCount: 1 };
    }
    // The bare plex_last_checked bump on the positive forward-check path — must
    // NOT disturb plex_available or the keys the guarded flip just wrote.
    if (sql.includes('UPDATE requests') && sql.includes('plex_last_checked')) {
      return { rows: [], rowCount: 1 };
    }
    // Notification recipient lookup (no email → email skipped, push still sent)
    if (sql.includes('SELECT u.id, u.email, u.username')) {
      return { rows: [{ id: 7, email: null, username: 'alice' }], rowCount: 1 };
    }
    if (sql.includes('FROM plex_movies')) {
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 1 };
  });
  return { pool: { query } as unknown as Pool, query, row };
}

describe('PlexAvailabilityService.manualCheck × real atomic guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPush.sendMediaAvailableNotification.mockResolvedValue(undefined);
    mockPlex.getMovieAvailabilityWithRatingKey.mockResolvedValue({
      probeFailed: false,
      isAvailable: true,
      ratingKey: 'rk-550',
      libraryKey: 'lib-1',
    });
  });

  it('sends exactly one push for a downloaded movie that Plex now has', async () => {
    // The "Downloaded" state: status already 'available', plex_available false.
    const { pool } = statefulPool({
      id: 1, title: 'Fight Club', year: 1999, status: 'available', plex_available: false, tmdb_id: 550, content_type: 'movie',
    });

    const result = await new PlexAvailabilityService(pool).manualCheck(1);

    expect(result.isAvailable).toBe(true);
    // The real guard let the flip through and the push actually fired — this is
    // the assertion that fails if plex_available is pre-stamped before the flip.
    expect(mockPush.sendMediaAvailableNotification).toHaveBeenCalledTimes(1);
    expect(mockSse.broadcast).toHaveBeenCalledWith(
      'request:changed',
      expect.objectContaining({ requestId: '1', newStatus: 'available' })
    );
  });

  it('notifies exactly once from the scheduler forward-check for a downloaded movie', async () => {
    // Same guard, exercised through the scheduler path. Before the forward-check
    // was switched to a read-only probe it pre-stamped plex_available, which
    // would make the guard no-op and drop this notification entirely.
    const row = {
      id: 1, title: 'Fight Club', year: 1999, status: 'available', plex_available: false,
      tmdb_id: 550, content_type: 'movie', user_id: 7, username: 'alice', email: null,
    };
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM settings')) {
        return {
          rows: [
            { key: 'plex_auto_detection', value: 'true' },
            { key: 'plex_detection_interval_minutes', value: '60' },
            { key: 'plex_availability_batch_size', value: '20' },
            // Reverse check ON — this is the phase that used to pre-stamp
            // "Downloaded" rows and permanently silence them.
            { key: 'plex_reverse_check_enabled', value: 'true' },
          ],
          rowCount: 4,
        };
      }
      // Reverse-check batch query. It must now exclude plex_available = false
      // rows; if it ever selects our downloaded row again this returns it and
      // the notification count assertion below will catch the regression.
      if (sql.includes("r.plex_available = true") && sql.includes('ORDER BY r.plex_last_checked')) {
        return { rows: row.plex_available === true ? [{ ...row }] : [], rowCount: 0 };
      }
      // Forward-check batch query
      if (sql.includes('ORDER BY r.plex_last_checked ASC NULLS FIRST')) {
        const eligible = (row.status === 'pending' || row.status === 'wanted')
          || (row.status === 'available' && row.plex_available === false);
        return { rows: eligible ? [{ ...row }] : [], rowCount: eligible ? 1 : 0 };
      }
      // Rating-key sync phase — nothing to do
      if (sql.includes('r.plex_movie_key IS NULL')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('UPDATE requests') && sql.includes('IS DISTINCT FROM')) {
        const guardPasses = row.status !== 'available' || row.plex_available !== true;
        if (!guardPasses) return { rows: [], rowCount: 0 };
        row.status = 'available';
        row.plex_available = true;
        return { rows: [{ id: '1' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE requests') && sql.includes('plex_available = $1')) {
        row.plex_available = params?.[0] === true;
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE requests') && sql.includes('plex_last_checked')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('SELECT u.id, u.email, u.username')) {
        return { rows: [{ id: 7, email: null, username: 'alice' }], rowCount: 1 };
      }
      if (sql.includes('FROM plex_movies')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 1 };
    });

    await new PlexAvailabilityService({ query } as unknown as Pool).checkAllAvailability();

    expect(mockPush.sendMediaAvailableNotification).toHaveBeenCalledTimes(1);
  });

  it('does not re-notify on a second manual check once the flip has landed', async () => {
    const { pool } = statefulPool({
      id: 1, title: 'Fight Club', year: 1999, status: 'available', plex_available: false, tmdb_id: 550, content_type: 'movie',
    });
    const service = new PlexAvailabilityService(pool);

    await service.manualCheck(1); // flips + notifies
    await service.manualCheck(1); // row now fully available → guard no-ops

    expect(mockPush.sendMediaAvailableNotification).toHaveBeenCalledTimes(1);
  });
});
