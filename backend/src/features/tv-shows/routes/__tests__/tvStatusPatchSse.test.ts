import type { Request, Response } from 'express';

// --- Mock the dependency graph the TV-requests router pulls in at import time ---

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
import { sseManager } from '../../../../shared/services/sseManager';

const mockedQuery = (pool as unknown as { query: jest.Mock }).query;
const mockedBroadcast = (sseManager as unknown as { broadcast: jest.Mock }).broadcast;

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

// Pull the PATCH /:id/status handler off the router stack, skipping middleware.
const getStatusHandler = (): Function => {
  const layer = (tvRequestRoutes as any).stack.find(
    (l: any) => l.route?.path === '/:id/status' && l.route?.methods?.patch
  );
  if (!layer) throw new Error('status route not found');
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

const SHOW_DB_ID = 'db-uuid-7';

const makeRequest = (status: string): Request => ({
  params: { id: SHOW_DB_ID },
  body: { status },
  user: { id: 1, username: 'dave', isAdmin: true }
} as unknown as Request);

const changedEvents = () =>
  mockedBroadcast.mock.calls.filter((c) => c[0] === 'request:changed');

describe('PATCH /tv-requests/:id/status — request:changed broadcast', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: the cascade transitions two episodes. Show metadata rides along
    // on the UPDATE's RETURNING — no follow-up SELECT.
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE requests')) {
        return {
          rows: [
            {
              id: 501, show_id: SHOW_DB_ID, season_number: 1, episode_number: 1,
              status: 'rejected', tmdb_id: 1396, show_title: 'Breaking Bad'
            },
            {
              id: 502, show_id: SHOW_DB_ID, season_number: 2, episode_number: 4,
              status: 'rejected', tmdb_id: 1396, show_title: 'Breaking Bad'
            }
          ]
        };
      }
      return { rows: [] };
    });
  });

  it('takes show metadata off the UPDATE, issuing no follow-up lookup', async () => {
    await getStatusHandler()(makeRequest('rejected'), createMockResponse());

    const metadataLookups = mockedQuery.mock.calls.filter(
      (c) => typeof c[0] === 'string'
        && c[0].includes('FROM tv_shows')
        && !c[0].includes('UPDATE requests')
    );
    expect(metadataLookups).toHaveLength(0);
    expect(changedEvents()[0][1]).toMatchObject({ tmdbId: 1396, title: 'Breaking Bad' });
  });

  it('emits exactly one event for the whole show-wide cascade', async () => {
    await getStatusHandler()(makeRequest('rejected'), createMockResponse());

    expect(changedEvents()).toHaveLength(1);
    expect(changedEvents()[0][1]).toEqual({
      changeType: 'update',
      requestId: '501',
      tmdbId: 1396,
      newStatus: 'rejected',
      title: 'Breaking Bad',
      contentType: 'episode',
      source: 'TVStatusPatch',
      timestamp: expect.any(Number)
    });
  });

  it('omits previousStatus — cascaded episodes may each start from a different status', async () => {
    await getStatusHandler()(makeRequest('rejected'), createMockResponse());

    expect(changedEvents()[0][1]).not.toHaveProperty('previousStatus');
  });

  it('stays silent when nothing actually transitioned', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE requests')) return { rows: [] };
      // Show exists, so this is a no-op success rather than a 404.
      return { rows: [{ show_id: SHOW_DB_ID }] };
    });

    const res = createMockResponse();
    await getStatusHandler()(makeRequest('rejected'), res);

    expect(changedEvents()).toHaveLength(0);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ episodesUpdated: 0 }));
  });

  it('rejects a non-admin before any broadcast', async () => {
    const req = {
      params: { id: SHOW_DB_ID },
      body: { status: 'rejected' },
      user: { id: 2, username: 'sarah', isAdmin: false }
    } as unknown as Request;
    const res = createMockResponse();

    await getStatusHandler()(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(changedEvents()).toHaveLength(0);
  });

  it('still returns success when the broadcast throws — the write already committed', async () => {
    mockedBroadcast.mockImplementation(() => { throw new Error('no subscribers'); });

    const res = createMockResponse();
    await getStatusHandler()(makeRequest('rejected'), res);

    expect(res.status).not.toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'rejected', episodesUpdated: 2 })
    );
  });
});
