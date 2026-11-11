/// <reference types="jest" />

/**
 * The "now available" email renders its rating as `${movieRating}/10`
 * (admin/services/emailService.ts, four call sites). The automated availability
 * path used to feed that from a *Rotten Tomatoes critics score* via
 *
 *     SELECT ... r.rotten_tomatoes_critics as vote_average ...
 *
 * so a film scoring 87% on RT was emailed to the requester as "87/10". The
 * alias made it invisible at the call site — `user.vote_average` reads as a
 * TMDB rating everywhere else in the file.
 *
 * The manual admin-approval path (requests.ts) always selected the real column
 * and was correct, so the two paths disagreed for the same film.
 *
 * The SQL assertion below is the actual regression pin: the aliasing happens in
 * Postgres, so a mocked pool cannot reproduce the value swap — only the shape
 * of the query proves which column is being read.
 */

jest.mock('../../../plex/services/plexSearchService', () => ({
  __esModule: true,
  default: { isMovieAvailable: jest.fn(), getTVShowAvailability: jest.fn() },
}));

jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: { sendMovieAvailableEmail: jest.fn(), sendTVShowAvailableEmail: jest.fn() },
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
  default: { getMovieImages: jest.fn() },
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

jest.mock('../followNotifier', () => ({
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
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import { Pool } from 'pg';
import emailService from '../../../admin/services/emailService';
import pushNotificationService from '../../../external-services/services/pushNotificationService';
import fanartService from '../../../external-services/services/fanartService';
import { createAvailabilityCheckService } from '../availabilityCheckService';

const mockEmailService = emailService as jest.Mocked<typeof emailService>;
const mockPush = pushNotificationService as jest.Mocked<typeof pushNotificationService>;
const mockFanart = fanartService as jest.Mocked<typeof fanartService>;

/** The user+request join the notification path issues. */
const USER_ROW = {
  id: 7,
  email: 'alice@example.com',
  username: 'alice',
  poster_path: '/poster.jpg',
  overview: 'A movie',
  vote_average: 7.7,
  content_rating: 'PG-13',
  genre_ids: [28],
};

describe('availability email — rating column', () => {
  let query: jest.Mock;
  let pool: Pool;

  beforeEach(() => {
    query = jest.fn(async (sql: string) => {
      if (sql.includes('SELECT u.id, u.email, u.username')) {
        return { rows: [USER_ROW], rowCount: 1 };
      }
      if (sql.includes('FROM plex_movies')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 1 };
    });
    pool = { query } as unknown as Pool;

    jest.clearAllMocks();
    mockFanart.getMovieImages.mockResolvedValue(null);
    mockPush.sendMediaAvailableNotification.mockResolvedValue(undefined);
    mockPush.wasMediaAvailableRecentlySent.mockResolvedValue(false);
  });

  const markAvailable = () =>
    createAvailabilityCheckService(pool).updateRequestToAvailable(
      { id: '123', tmdb_id: 550, title: 'Fight Club', status: 'pending' } as never,
      'test'
    );

  it('reads the TMDB vote_average, not the RT critics score', async () => {
    await markAvailable();

    const userSql = query.mock.calls
      .map((c) => c[0] as string)
      .find((sql) => sql.includes('SELECT u.id, u.email, u.username'));

    expect(userSql).toBeDefined();
    // The real TMDB column must be selected...
    expect(userSql).toMatch(/r\.vote_average/);
    // ...and the 0-100 RT score must not be masquerading as it.
    expect(userSql).not.toMatch(/rotten_tomatoes_critics\s+as\s+vote_average/i);
  });

  it('forwards that rating to the email as movieRating', async () => {
    await markAvailable();

    expect(mockEmailService.sendMovieAvailableEmail).toHaveBeenCalledWith(
      expect.objectContaining({ movieRating: 7.7 })
    );
  });
});
