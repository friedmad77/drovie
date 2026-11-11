/// <reference types="jest" />

/**
 * Regression pins for the bug that silently suppressed *every* TV availability
 * notification this app has ever produced (253 flipped episode requests, 0
 * notifications, across 7 users).
 *
 * `sendTVShowAvailableNotifications` selects `tv.first_air_date` — a Postgres
 * `date`, which node-postgres returns as a JS `Date` — and forwards it as
 * `firstAirDate`, a field `EmailData` declares as `string`. The email templates
 * call `.split('-')` on it, so the call threw
 * `TypeError: data.firstAirDate?.split is not a function`. TypeScript could not
 * catch it: `pool.query()` rows are `any`.
 *
 * That alone would only have cost the email. What cost the push, the in-app
 * inbox row and the "+1" fan-out is that the TV email call was not wrapped in
 * its own try/catch, unlike the movie path. The throw unwound past
 * `sendMediaAvailableNotification` — the only writer of media inbox rows — to
 * the method-level catch, which logged and returned.
 *
 * The two tests are deliberately independent: the first pins the value, the
 * second pins the containment. Fixing only the coercion leaves the trap armed
 * for the next formatting bug in an email template.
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

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import { Pool } from 'pg';
import emailService from '../../../admin/services/emailService';
import pushNotificationService from '../../../external-services/services/pushNotificationService';
import { notifyShowFollowers } from '../followNotifier';
import { createAvailabilityCheckService } from '../availabilityCheckService';

const mockEmailService = emailService as jest.Mocked<typeof emailService>;
const mockPush = pushNotificationService as jest.Mocked<typeof pushNotificationService>;
const mockNotifyShowFollowers = notifyShowFollowers as jest.Mock;

/**
 * The row `sendTVShowAvailableNotifications` reads. `first_air_date` is a real
 * `Date` because that is exactly what pg hands back for a `date` column — using
 * a string here would make the test pass against the broken code.
 */
const TV_ROW = {
  user_id: 1,
  email: 'alice@example.com',
  username: 'alice',
  season_number: 3,
  episode_number: 4,
  episode_title: 'Murder Hornets',
  show_tmdb_id: 113962,
  show_title: 'Lioness',
  show_overview: 'Cruz Manuelos is recruited to join the CIA Lioness program.',
  poster_path: '/poster.jpg',
  backdrop_path: '/backdrop.jpg',
  first_air_date: new Date(2023, 6, 23),
  vote_average: 8.0,
  genre_ids: [18, 10768],
  content_rating: 'TV-MA',
};

const EPISODE_REQUEST = {
  id: '782',
  tmdb_id: 113962,
  title: 'Lioness',
  status: 'wanted',
  content_type: 'episode',
  season_number: 3,
  episode_number: 4,
};

describe('TV availability notifications', () => {
  let query: jest.Mock;
  let pool: Pool;

  beforeEach(() => {
    query = jest.fn(async (sql: string) => {
      // The guarded flip must report a real transition, or the method returns
      // before notifying anyone.
      if (sql.includes('UPDATE requests')) {
        return { rows: [{ id: '782' }], rowCount: 1 };
      }
      if (sql.includes('u.id as user_id')) {
        return { rows: [TV_ROW], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    pool = { query } as unknown as Pool;

    jest.clearAllMocks();
    mockPush.sendMediaAvailableNotification.mockResolvedValue(undefined);
    mockPush.wasMediaAvailableRecentlySent.mockResolvedValue(false);
    mockNotifyShowFollowers.mockResolvedValue(undefined);
    mockEmailService.sendTVShowAvailableEmail.mockResolvedValue(undefined as never);
  });

  const markAvailable = () =>
    createAvailabilityCheckService(pool).updateRequestToAvailable(
      EPISODE_REQUEST as never,
      'test'
    );

  it('sends firstAirDate to the email as a YYYY-MM-DD string, not a Date', async () => {
    await markAvailable();

    expect(mockEmailService.sendTVShowAvailableEmail).toHaveBeenCalledWith(
      expect.objectContaining({ firstAirDate: '2023-07-23' })
    );
  });

  it('still pushes and fans out when the availability email throws', async () => {
    mockEmailService.sendTVShowAvailableEmail.mockRejectedValue(
      new TypeError('data.firstAirDate?.split is not a function')
    );

    await markAvailable();

    // The push service is the only writer of the media inbox row, so this
    // assertion covers the missing iOS/web inbox entry as well as the banner.
    expect(mockPush.sendMediaAvailableNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaTitle: 'Lioness',
        mediaType: 'tvshow',
        requestId: '782',
        userId: 1,
      })
    );
    expect(mockNotifyShowFollowers).toHaveBeenCalled();
  });
});
