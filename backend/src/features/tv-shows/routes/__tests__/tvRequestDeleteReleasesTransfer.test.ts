import type { Request, Response } from 'express';

// Deleting an in-flight episode request must hand its put.io transfer to
// releaseTransferIfUnused, or the finished transfer lingers on put.io and the
// next download of the same torrent silently relinks it ("already exists").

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

jest.mock('../../../external-services/services/putioTransferRelease', () => ({
  IN_FLIGHT_STATUSES: ['acquiring', 'approved'],
  releaseInFlightTransfers: jest.fn().mockResolvedValue(undefined)
}));

import tvRequestRoutes from '../tv-show-requests';
import { pool } from '../../../../shared/database/db';
import { releaseInFlightTransfers } from '../../../external-services/services/putioTransferRelease';

const mockedQuery = (pool as unknown as { query: jest.Mock }).query;
const mockedRelease = releaseInFlightTransfers as jest.Mock;

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

const getHandler = (path: string): Function => {
  const layer = (tvRequestRoutes as any).stack.find(
    (l: any) => l.route?.path === path && l.route?.methods?.delete
  );
  if (!layer) throw new Error(`DELETE ${path} not found`);
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

const admin = { id: 1, username: 'dave', isAdmin: true };

/** Route pool.query by SQL: SELECTs see `existing`, the DELETE returns `deleted`. */
const routeQueries = (existing: object[], deleted: object[]) => {
  mockedQuery.mockImplementation(async (sql: string) => {
    if (/^\s*DELETE/i.test(sql)) return { rows: deleted, rowCount: deleted.length };
    if (/COUNT\(\*\)/i.test(sql)) return { rows: [{ count: String(existing.length) }] };
    return { rows: existing, rowCount: existing.length };
  });
};

describe('DELETE /tv-requests/episodes/:requestId — put.io transfer release', () => {
  beforeEach(() => jest.clearAllMocks());

  it('hands the deleted row, with its status and transfer, to the release', async () => {
    const deletedRow = { status: 'acquiring', putio_transfer_id: 4242 };
    routeQueries([{ id: 940, user_id: 1, content_type: 'episode' }], [deletedRow]);

    await getHandler('/episodes/:requestId')({ params: { requestId: '940' }, user: admin } as unknown as Request, createMockResponse());

    expect(mockedRelease).toHaveBeenCalledWith([deletedRow]);
    const deleteSql = mockedQuery.mock.calls.map(([sql]) => sql).find((sql: string) => /^\s*DELETE/i.test(sql));
    expect(deleteSql).toMatch(/RETURNING status, putio_transfer_id/);
  });
});

describe('DELETE /tv-requests/:id — put.io transfer release', () => {
  beforeEach(() => jest.clearAllMocks());

  it('hands every deleted episode row to the release', async () => {
    const deletedRows = [
      { status: 'acquiring', putio_transfer_id: 4242 },
      { status: 'acquiring', putio_transfer_id: 4242 },
      { status: 'wanted', putio_transfer_id: null }
    ];
    routeQueries([{}, {}, {}], deletedRows);

    await getHandler('/:id')({ params: { id: 'show-uuid' }, user: admin } as unknown as Request, createMockResponse());

    expect(mockedRelease).toHaveBeenCalledWith(deletedRows);
  });
});
