/// <reference types="jest" />

const mockUpdateRequestToAvailable = jest.fn().mockResolvedValue(undefined);

jest.mock('../plexSearchService', () => ({
  __esModule: true,
  default: {
    getMovieAvailabilityWithRatingKey: jest.fn(),
    getEpisodeAvailabilityWithRatingKey: jest.fn(),
  },
}));

jest.mock('../plexEpisodeSyncLookup', () => ({
  __esModule: true,
  resolveEpisodeAvailabilityByTmdbId: jest.fn(),
}));

jest.mock('../../../requests/services/availabilityCheckService', () => ({
  __esModule: true,
  createAvailabilityCheckService: jest.fn(() => ({
    updateRequestToAvailable: mockUpdateRequestToAvailable,
  })),
}));

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: { sendMovieAvailableEmail: jest.fn() },
}));

jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: {
    sendMediaAvailableNotification: jest.fn(),
    wasMediaAvailableRecentlySent: jest.fn().mockResolvedValue(false),
  },
}));

jest.mock('../../../admin/services/apiResponseCacheService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    invalidateCache: jest.fn().mockResolvedValue(undefined),
  })),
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
    serviceDebug: jest.fn(),
  }),
}));

import { Pool } from 'pg';
import plexSearchService from '../plexSearchService';
import { createAvailabilityCheckService } from '../../../requests/services/availabilityCheckService';
import PlexAvailabilityService from '../plexAvailabilityService';

const mockPlex = plexSearchService as jest.Mocked<typeof plexSearchService>;
const mockCreateAvailabilityCheckService =
  createAvailabilityCheckService as jest.MockedFunction<typeof createAvailabilityCheckService>;

/**
 * A movie that finished downloading on put.io is already status='available'
 * with plex_available=false — the UI's "Downloaded" state. The manual refresh
 * on the movie detail page is what should notice Plex has since indexed it.
 */
const downloadedAwaitingPlex = {
  id: 1,
  title: 'Fight Club',
  year: 1999,
  status: 'available',
  plex_available: false,
  tmdb_id: 550,
  content_type: 'movie',
};

describe('PlexAvailabilityService.manualCheck', () => {
  let query: jest.Mock;
  let pool: Pool;
  let requestRow: Record<string, unknown>;

  beforeEach(() => {
    jest.clearAllMocks();
    // Re-seed after the clear so the factory keeps returning our spy.
    mockUpdateRequestToAvailable.mockResolvedValue(undefined);
    mockCreateAvailabilityCheckService.mockReturnValue({
      updateRequestToAvailable: mockUpdateRequestToAvailable,
    } as never);
    requestRow = { ...downloadedAwaitingPlex };

    query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM requests r') && sql.includes('WHERE r.id = $1')) {
        return { rows: [requestRow], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    pool = { query } as unknown as Pool;
  });

  it('flips the request to available and notifies when Plex now has the movie', async () => {
    mockPlex.getMovieAvailabilityWithRatingKey.mockResolvedValue({
      probeFailed: false,
      isAvailable: true,
      ratingKey: 'rk-550',
      libraryKey: 'lib-1',
    });

    const result = await new PlexAvailabilityService(pool).manualCheck(1);

    expect(result.isAvailable).toBe(true);
    expect(mockUpdateRequestToAvailable).toHaveBeenCalledTimes(1);

    const [request, context, options] = mockUpdateRequestToAvailable.mock.calls[0];
    expect(request).toMatchObject({ id: '1', title: 'Fight Club', content_type: 'movie' });
    expect(context).toBe('Manual Plex Check');
    expect(options).toEqual({ plexMovieKey: 'rk-550', plexLibraryKey: 'lib-1' });

    // Regression guard for the self-race: the transition path must NOT pre-stamp
    // plex_available (updatePlexAvailability, distinctively `plex_last_checked =
    // CURRENT_TIMESTAMP`) before the guarded flip — doing so defeated
    // updateRequestToAvailable's atomic guard and silenced the notification.
    const preStampWrites = query.mock.calls.filter(([sql]: [string]) => sql.includes('plex_last_checked'));
    expect(preStampWrites).toHaveLength(0);
  });

  it('does not notify again once the request is already marked available on Plex', async () => {
    requestRow = { ...downloadedAwaitingPlex, plex_available: true, status: 'available' };
    mockPlex.getMovieAvailabilityWithRatingKey.mockResolvedValue({
      probeFailed: false,
      isAvailable: true,
      ratingKey: 'rk-550',
    });

    await new PlexAvailabilityService(pool).manualCheck(1);

    expect(mockUpdateRequestToAvailable).not.toHaveBeenCalled();
  });

  it('still catches up a request whose plex_available was flipped but status lagged', async () => {
    requestRow = { ...downloadedAwaitingPlex, plex_available: true, status: 'acquiring' };
    mockPlex.getMovieAvailabilityWithRatingKey.mockResolvedValue({
      probeFailed: false,
      isAvailable: true,
      ratingKey: 'rk-550',
    });

    await new PlexAvailabilityService(pool).manualCheck(1);

    expect(mockUpdateRequestToAvailable).toHaveBeenCalledTimes(1);
  });

  it('does not notify when the movie is not on Plex', async () => {
    mockPlex.getMovieAvailabilityWithRatingKey.mockResolvedValue({ isAvailable: false, probeFailed: false });

    await new PlexAvailabilityService(pool).manualCheck(1);

    expect(mockUpdateRequestToAvailable).not.toHaveBeenCalled();
    // Non-transition path still persists the probe result + audit timestamp.
    expect(query.mock.calls.some(([sql]: [string]) => sql.includes('plex_last_checked'))).toBe(true);
  });

  it('refuses to notify an episode request off the back of a movie-title search', async () => {
    requestRow = { ...downloadedAwaitingPlex, content_type: 'episode' };
    mockPlex.getMovieAvailabilityWithRatingKey.mockResolvedValue({
      probeFailed: false,
      isAvailable: true,
      ratingKey: 'rk-550',
    });

    await new PlexAvailabilityService(pool).manualCheck(1);

    expect(mockUpdateRequestToAvailable).not.toHaveBeenCalled();
  });
});
