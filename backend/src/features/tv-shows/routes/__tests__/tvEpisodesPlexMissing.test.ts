import type { Request, Response } from 'express';

// GET /tv-requests/episodes must report put.io-finished-but-never-on-Plex
// episodes, so the cards can stop drawing a "download complete" checkmark.

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() }
}));

jest.mock('../../../../shared/services/sseManager', () => ({
  sseManager: { broadcast: jest.fn() }
}));

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getJackettConfig: jest.fn() }
}));

jest.mock('../../../requests/services/availabilityService', () => ({
  getAvailabilityService: jest.fn()
}));

jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: { sendTVShowAvailableEmail: jest.fn() }
}));

jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: { sendMediaAvailableNotification: jest.fn() }
}));

jest.mock('../../../external-services/services/putioService', () => ({
  __esModule: true,
  default: { isConfigured: jest.fn(), addTransfer: jest.fn(), getTransfer: jest.fn() },
  PutioTransferAlreadyExistsError: class extends Error {}
}));

jest.mock('../../../external-services/services/transferStateTracker', () => ({
  transferStateTracker: {
    getStallStateByTransferId: jest.fn(() => new Map()),
    track: jest.fn(),
    untrack: jest.fn()
  }
}));

import tvRequestRoutes from '../tv-show-requests';
import { pool } from '../../../../shared/database/db';
import { transferStateTracker } from '../../../external-services/services/transferStateTracker';

const mockedQuery = (pool as unknown as { query: jest.Mock }).query;

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

const getEpisodesHandler = (): Function => {
  const layer = (tvRequestRoutes as any).stack.find(
    (l: any) => l.route?.path === '/episodes' && l.route?.methods?.get
  );
  if (!layer) throw new Error('GET /episodes not found');
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

const episodeRow = (overrides: Record<string, unknown>) => ({
  request_id: 940, season_number: 1, episode_number: 2, status: 'acquiring',
  requested_at: new Date('2026-09-30T21:29:44Z'), putio_transfer_id: 4242,
  tmdb_id: 734, show_title: 'Magnum, P.I.', username: 'dave', ...overrides
});

describe('GET /tv-requests/episodes — putioTransferPlexMissing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (transferStateTracker.getStallStateByTransferId as jest.Mock).mockReturnValue(new Map());
  });

  it('selects the shared plex-missing expression', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });

    await getEpisodesHandler()({ user: { id: 1, isAdmin: true } } as unknown as Request, createMockResponse());

    expect(mockedQuery.mock.calls[0][0]).toMatch(/AS plex_missing/);
    expect(mockedQuery.mock.calls[0][0]).toMatch(/LOCALTIMESTAMP - INTERVAL '2 hours'/);
  });

  it('passes the flag through, defaulting to false', async () => {
    mockedQuery.mockResolvedValue({
      rows: [episodeRow({ plex_missing: true }), episodeRow({ request_id: 941, plex_missing: null })]
    });
    const res = createMockResponse();

    await getEpisodesHandler()({ user: { id: 1, isAdmin: true } } as unknown as Request, res);

    const episodes = (res.json as jest.Mock).mock.calls[0][0];
    expect(episodes.map((e: any) => e.putioTransferPlexMissing)).toEqual([true, false]);
  });
});
