import type { Request, Response } from 'express';

// Cancelling one episode of a season pack used to cancel the put.io transfer
// every sibling episode shares. The cancel route now unlinks its own row and
// leaves the delete to releaseTransferIfUnused, which only releases the
// transfer once nothing in flight still uses it.

jest.mock('../../services/putioService', () => ({
  __esModule: true,
  default: { isConfigured: jest.fn(), deleteTransfer: jest.fn() },
  PutioTransferAlreadyExistsError: class extends Error {}
}));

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

jest.mock('p-limit', () => ({
  __esModule: true,
  default: () => (fn: () => unknown) => fn()
}));

jest.mock('../../services/transferStateTracker', () => ({
  transferStateTracker: { track: jest.fn(), untrack: jest.fn() }
}));

jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({
  __esModule: true,
  default: {}
}));

jest.mock('../../services/putioTransferRelease', () => ({
  IN_FLIGHT_STATUSES: ['acquiring', 'approved'],
  releaseTransferIfUnused: jest.fn().mockResolvedValue('released')
}));

import putioRoutes from '../putio';
import putioService from '../../services/putioService';
import { pool } from '../../../../shared/database/db';
import { releaseTransferIfUnused } from '../../services/putioTransferRelease';

const mockedPutio = putioService as jest.Mocked<typeof putioService>;
const mockedQuery = (pool as unknown as { query: jest.Mock }).query;
const mockedRelease = releaseTransferIfUnused as jest.Mock;

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

const getCancelHandler = (): Function => {
  const layer = (putioRoutes as any).stack.find(
    (l: any) => l.route?.path === '/requests/:requestId/cancel' && l.route?.methods?.post
  );
  if (!layer) throw new Error('cancel route not found');
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

const routeQueries = (transferStatus: string) => {
  mockedQuery.mockImplementation(async (sql: string) => {
    if (/putio_transfer_status FROM requests/i.test(sql)) return { rows: [{ putio_transfer_status: transferStatus }] };
    if (/^\s*SELECT/i.test(sql)) {
      return { rows: [{ id: 940, title: 'Magnum, P.I. S01E02', status: 'acquiring', content_type: 'episode', putio_transfer_id: 4242 }] };
    }
    return { rows: [], rowCount: 1 };
  });
};

describe('POST /putio/requests/:requestId/cancel — shared transfer handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedPutio.isConfigured.mockResolvedValue(true);
  });

  it('unlinks the request before handing the transfer to releaseTransferIfUnused', async () => {
    routeQueries('SEEDING');
    const res = createMockResponse();

    await getCancelHandler()({ params: { requestId: '940' } } as unknown as Request, res);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
    expect(mockedRelease).toHaveBeenCalledWith(4242);
    // The reset must be committed first, or this row would still count as a
    // user of the transfer and it would never be released.
    const resetOrder = mockedQuery.mock.invocationCallOrder[
      mockedQuery.mock.calls.findIndex(([sql]) => /UPDATE requests/i.test(sql))
    ];
    expect(resetOrder).toBeLessThan(mockedRelease.mock.invocationCallOrder[0]);
  });

  it('never deletes the transfer directly, so siblings sharing it keep downloading', async () => {
    routeQueries('DOWNLOADING');

    await getCancelHandler()({ params: { requestId: '940' } } as unknown as Request, createMockResponse());

    expect(mockedPutio.deleteTransfer).not.toHaveBeenCalled();
  });

  it('skips the release when the transfer is already gone from put.io', async () => {
    routeQueries('NOT_FOUND');

    await getCancelHandler()({ params: { requestId: '940' } } as unknown as Request, createMockResponse());

    expect(mockedRelease).not.toHaveBeenCalled();
  });
});
