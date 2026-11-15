/// <reference types="jest" />

jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: {
    isMovieAvailable: jest.fn(),
    getTVShowAvailability: jest.fn(),
  },
}));

jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: {
    sendMovieAvailableEmail: jest.fn(),
    sendTVShowAvailableEmail: jest.fn(),
  },
}));

jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: {
    sendMediaAvailableNotification: jest.fn(),
    wasMediaAvailableRecentlySent: jest.fn().mockResolvedValue(false),
  },
}));

jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: {
    getMovieImages: jest.fn(),
  },
}));

jest.mock('../../../admin/services/apiResponseCacheService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    invalidateCache: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: {
    broadcast: jest.fn(),
  },
}));

jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({
  __esModule: true,
  default: {
    invalidateTVShow: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../followNotifier', () => ({
  __esModule: true,
  notifyShowFollowers: jest.fn().mockResolvedValue(undefined),
  notifyMovieFollowers: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../notifications/services/notificationLogService', () => ({
  __esModule: true,
  default: {
    logNotification: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    status: jest.fn(),
    success: jest.fn(),
    batch: jest.fn(),
  }),
}));

import { Pool } from 'pg';
import emailService from '../../../admin/services/emailService';
import pushNotificationService from '../../../external-services/services/pushNotificationService';
import fanartService from '../../../external-services/services/fanartService';
import { sseManager } from '../../../../shared/services/sseManager';
import { createAvailabilityCheckService } from '../availabilityCheckService';
import { notifyMovieFollowers } from '../followNotifier';

const mockEmailService = emailService as jest.Mocked<typeof emailService>;
const mockPushNotificationService = pushNotificationService as jest.Mocked<typeof pushNotificationService>;
const mockFanartService = fanartService as jest.Mocked<typeof fanartService>;
const mockSseManager = sseManager as jest.Mocked<typeof sseManager>;
const mockNotifyMovieFollowers = notifyMovieFollowers as jest.MockedFunction<typeof notifyMovieFollowers>;

const requestUser = (email: string | null) => ({
  id: 7,
  email,
  username: 'alice',
  poster_path: '/poster.jpg',
  overview: 'A movie',
  vote_average: 87,
  content_rating: 'PG-13',
  genre_ids: [28],
});

describe('AvailabilityCheckService.updateRequestToAvailable', () => {
  let query: jest.Mock;
  let pool: Pool;
  let userEmail: string | null;

  beforeEach(() => {
    userEmail = null;
    query = jest.fn(async (sql: string) => {
      if (sql.includes('SELECT u.id, u.email, u.username')) {
        return {
          rows: [requestUser(userEmail)],
          rowCount: 1,
        };
      }

      if (sql.includes('SELECT background_square_url, clearlogo_url FROM plex_movies')) {
        return { rows: [], rowCount: 0 };
      }

      return { rows: [], rowCount: 1 };
    });
    pool = { query } as unknown as Pool;

    jest.clearAllMocks();
    mockFanartService.getMovieImages.mockResolvedValue(null);
    mockPushNotificationService.sendMediaAvailableNotification.mockResolvedValue(undefined);
  });

  it('marks Plex metadata and sends push even when the user has no email address', async () => {
    const service = createAvailabilityCheckService(pool);

    await service.updateRequestToAvailable({
      id: '123',
      tmdb_id: 550,
      title: 'Fight Club',
      status: 'pending',
      content_type: 'movie',
      year: 1999,
    }, 'plex-webhook:library.new', { plexMovieKey: 'rk-550' });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('plex_available = true'),
      ['available', '123', 'rk-550', null]
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('plex_movie_key = COALESCE($3, plex_movie_key)'),
      ['available', '123', 'rk-550', null]
    );
    expect(mockEmailService.sendMovieAvailableEmail).not.toHaveBeenCalled();
    expect(mockPushNotificationService.sendMediaAvailableNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaTitle: 'Fight Club',
        mediaType: 'movie',
        mediaId: 550,
        requestId: 123,
        userId: 7,
      })
    );
    expect(mockSseManager.broadcast).toHaveBeenCalledWith(
      'request:changed',
      expect.objectContaining({
        requestId: '123',
        previousStatus: 'pending',
        newStatus: 'available',
        source: 'plex-webhook:library.new',
      })
    );
  });

  it('suppresses BOTH the email and the push when the cooldown reports a recent notification', async () => {
    // The cooldown lives in the push service, but the availability email is sent
    // from here — so gating only the push would still have delivered 24
    // duplicate emails in a rerun of the hourly-loop incident. The check must
    // run before either channel. See CLAUDE.md's availability-flip contract.
    userEmail = 'alice@example.com';
    mockPushNotificationService.wasMediaAvailableRecentlySent.mockResolvedValue(true);

    const service = createAvailabilityCheckService(pool);

    await service.updateRequestToAvailable({
      id: '123',
      tmdb_id: 550,
      title: 'Fight Club',
      status: 'pending',
      content_type: 'movie',
      year: 1999,
    }, 'Scheduler');

    expect(mockEmailService.sendMovieAvailableEmail).not.toHaveBeenCalled();
    expect(mockPushNotificationService.sendMediaAvailableNotification).not.toHaveBeenCalled();
  });

  it('still fans out to followers when the OWNER is inside their cooldown', async () => {
    // The owner's cooldown is per (owner, request). Followers each have their
    // own — applied inside sendMediaAvailableNotification — so suppressing the
    // owner must not silently drop everyone who "+1"d the request.
    userEmail = 'alice@example.com';
    mockPushNotificationService.wasMediaAvailableRecentlySent.mockResolvedValue(true);

    const service = createAvailabilityCheckService(pool);

    await service.updateRequestToAvailable({
      id: '123',
      tmdb_id: 550,
      title: 'Fight Club',
      status: 'pending',
      content_type: 'movie',
      year: 1999,
    }, 'Scheduler');

    expect(mockEmailService.sendMovieAvailableEmail).not.toHaveBeenCalled();
    expect(mockPushNotificationService.sendMediaAvailableNotification).not.toHaveBeenCalled();
    expect(mockNotifyMovieFollowers).toHaveBeenCalledTimes(1);
  });

  it('sends the email and push when the cooldown reports no recent notification', async () => {
    userEmail = 'alice@example.com';
    mockPushNotificationService.wasMediaAvailableRecentlySent.mockResolvedValue(false);

    const service = createAvailabilityCheckService(pool);

    await service.updateRequestToAvailable({
      id: '123',
      tmdb_id: 550,
      title: 'Fight Club',
      status: 'pending',
      content_type: 'movie',
      year: 1999,
    }, 'Scheduler');

    expect(mockEmailService.sendMovieAvailableEmail).toHaveBeenCalledTimes(1);
    expect(mockPushNotificationService.sendMediaAvailableNotification).toHaveBeenCalledTimes(1);
  });

  it('skips SSE and notifications when the atomic flip matches no row (already available)', async () => {
    // Simulate a concurrent caller having already flipped the row: the guarded
    // UPDATE ... RETURNING id affects zero rows, so this call must be a no-op.
    query = jest.fn(async (sql: string) => {
      if (sql.includes('UPDATE requests')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT u.id, u.email, u.username')) {
        return { rows: [requestUser(userEmail)], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    pool = { query } as unknown as Pool;

    const service = createAvailabilityCheckService(pool);

    await service.updateRequestToAvailable({
      id: '999',
      tmdb_id: 550,
      title: 'Fight Club',
      status: 'available',
      content_type: 'movie',
      year: 1999,
    }, 'plex-webhook:library.new', { plexMovieKey: 'rk-550' });

    expect(mockSseManager.broadcast).not.toHaveBeenCalled();
    expect(mockPushNotificationService.sendMediaAvailableNotification).not.toHaveBeenCalled();
    expect(mockEmailService.sendMovieAvailableEmail).not.toHaveBeenCalled();
  });

  it('still sends push when the available email fails', async () => {
    userEmail = 'alice@example.com';
    mockEmailService.sendMovieAvailableEmail.mockRejectedValue(new Error('smtp down'));

    const service = createAvailabilityCheckService(pool);

    await service.updateRequestToAvailable({
      id: '124',
      tmdb_id: 603,
      title: 'The Matrix',
      status: 'acquiring',
      content_type: 'movie',
      year: 1999,
    }, 'Scheduler');

    expect(mockEmailService.sendMovieAvailableEmail).toHaveBeenCalled();
    expect(mockPushNotificationService.sendMediaAvailableNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaTitle: 'The Matrix',
        mediaId: 603,
        requestId: 124,
        userId: 7,
      })
    );
  });
});

describe('AvailabilityCheckService episode reconciliation (WS1)', () => {
  let query: jest.Mock;
  let pool: Pool;

  // A real UUID request id — proves notifications carry the id intact rather
  // than parseInt-ing it to NaN (requests.id is a UUID column).
  const EPISODE_UUID = 'a1b2c3d4-0000-4000-8000-0000000009';

  // A wanted Schitt's Creek episode whose Plex library title is mangled
  // ("Schitt$ Creek"). The id-based resolver matches on tmdb id, so the
  // title divergence is irrelevant and the episode still flips to available.
  beforeEach(() => {
    jest.clearAllMocks();
    mockPushNotificationService.sendMediaAvailableNotification.mockResolvedValue(undefined);

    query = jest.fn(async (sql: string) => {
      // Initial request list (forward-check candidates)
      if (sql.includes('FROM requests r') && sql.includes('ORDER BY r.requested_at DESC')) {
        return {
          rows: [
            {
              id: EPISODE_UUID,
              tmdb_id: 61662,
              title: "Schitt's Creek",
              status: 'wanted',
              content_type: 'episode',
              show_id: 'show-1',
              season_number: 1,
              episode_number: 1,
              show_title: "Schitt's Creek",
              first_air_date: '2015-01-13',
              requested_by: 'alice',
            },
          ],
          rowCount: 1,
        };
      }

      // id-based episode resolver: tmdb 61662 S1E1 IS present in plex sync
      // tables (despite the mangled Plex title)
      if (sql.includes('FROM plex_tv_shows ps') && sql.includes('plex_tv_episodes pe')) {
        return { rows: [{ plex_rating_key: 'ep-900', show_rating_key: '52632' }], rowCount: 1 };
      }

      // TV-aware notification lookup — no email → email skipped, push still sent
      if (sql.includes('u.id as user_id') && sql.includes('tv.show_overview')) {
        return {
          rows: [
            {
              user_id: 7,
              email: null,
              username: 'alice',
              season_number: 1,
              episode_number: 1,
              show_tmdb_id: 61662,
              show_title: "Schitt's Creek",
            },
          ],
          rowCount: 1,
        };
      }

      // UPDATE requests ... SET status = 'available'
      return { rows: [], rowCount: 1 };
    });
    pool = { query } as unknown as Pool;
  });

  it('flips a wanted episode to available via the id-based resolver despite a Plex title mismatch', async () => {
    const service = createAvailabilityCheckService(pool);

    const result = await service.checkAndUpdateAllRequestsForStatuses(['wanted'], 'test');

    expect(result).toEqual({ checkedCount: 1, updatedCount: 1 });

    // Resolved by show tmdb id + season + episode, not by title.
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('ps.tmdb_id = $1'),
      [61662, 1, 1, null]
    );

    // Status flipped to available.
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('plex_available = true'),
      expect.arrayContaining(['available', EPISODE_UUID])
    );

    // TV-aware push notification (not a movie notification). requestId is the
    // UUID-safe string id (not parseInt, which would yield NaN for real UUIDs).
    expect(mockPushNotificationService.sendMediaAvailableNotification).toHaveBeenCalledWith(
      expect.objectContaining({ mediaType: 'tvshow', mediaId: 61662, requestId: EPISODE_UUID, userId: 7 })
    );
    expect(mockEmailService.sendMovieAvailableEmail).not.toHaveBeenCalled();

    // SSE broadcast for the episode flip.
    expect(mockSseManager.broadcast).toHaveBeenCalledWith(
      'request:changed',
      expect.objectContaining({ requestId: EPISODE_UUID, newStatus: 'available', contentType: 'episode' })
    );
  });

  it('leaves a wanted episode untouched when it is absent from the sync tables', async () => {
    query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM requests r') && sql.includes('ORDER BY r.requested_at DESC')) {
        return {
          rows: [
            {
              id: '901',
              tmdb_id: 61662,
              title: "Schitt's Creek",
              status: 'wanted',
              content_type: 'episode',
              show_id: 'show-1',
              season_number: 9,
              episode_number: 9,
              show_title: "Schitt's Creek",
              first_air_date: '2015-01-13',
              requested_by: 'alice',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM plex_tv_shows ps') && sql.includes('plex_tv_episodes pe')) {
        return { rows: [], rowCount: 0 }; // not present on Plex
      }
      return { rows: [], rowCount: 1 };
    });
    pool = { query } as unknown as Pool;

    const service = createAvailabilityCheckService(pool);
    const result = await service.checkAndUpdateAllRequestsForStatuses(['wanted'], 'test');

    expect(result).toEqual({ checkedCount: 1, updatedCount: 0 });
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('plex_available = true'),
      expect.anything()
    );
    expect(mockPushNotificationService.sendMediaAvailableNotification).not.toHaveBeenCalled();
  });
});
