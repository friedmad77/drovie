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
  default: { getJackettConfig: jest.fn(), getDownloadProvider: jest.fn().mockResolvedValue('putio') }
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
  default: {
    isConfigured: jest.fn(),
    addTransfer: jest.fn(),
    addTransferFromBuffer: jest.fn(),
    getTransfer: jest.fn()
  },
  PutioTransferAlreadyExistsError: class extends Error {
    constructor(message: string, public existingTransferId: number) {
      super(message);
      this.name = 'PutioTransferAlreadyExistsError';
    }
  }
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
import settingsService from '../../../admin/services/settingsService';
import putioService, {
  PutioTransferAlreadyExistsError
} from '../../../external-services/services/putioService';

const mockedQuery = (pool as unknown as { query: jest.Mock }).query;
const mockedBroadcast = (sseManager as unknown as { broadcast: jest.Mock }).broadcast;
const mockedJackettConfig = (settingsService as unknown as {
  getJackettConfig: jest.Mock;
}).getJackettConfig;
const mockedPutio = putioService as unknown as {
  addTransfer: jest.Mock;
  addTransferFromBuffer: jest.Mock;
  getTransfer: jest.Mock;
};

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

// Pull the POST /episodes/:requestId/download handler off the router stack,
// skipping the auth middleware layers.
const getDownloadHandler = (): Function => {
  const layer = (tvRequestRoutes as any).stack.find(
    (l: any) => l.route?.path === '/episodes/:requestId/download' && l.route?.methods?.post
  );
  if (!layer) throw new Error('episode download route not found');
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

const REQUEST_ID = '4242';

const makeRequest = (magnetUri = 'magnet:?xt=urn:btih:abc'): Request => ({
  params: { requestId: REQUEST_ID },
  body: { magnetUri },
  user: { id: 1, username: 'dave', isAdmin: true }
} as unknown as Request);

/**
 * put.io reports `percent_done` already on a 0-100 scale, so a mid-flight
 * transfer looks like this. `putio_transfer_progress` is DECIMAL(5,2), i.e.
 * max 999.99 — a stray `* 100` here writes 4500 and Postgres aborts the
 * UPDATE with a numeric field overflow.
 */
const IN_FLIGHT_TRANSFER = {
  id: 99001,
  status: 'DOWNLOADING',
  percent_done: 45,
  completion_percent: 30,
  down_speed: 1_500_000
};

/** The progress value handed to the `putio_transfer_progress` UPDATE parameter. */
const progressWrittenToDb = (): unknown => {
  const call = mockedQuery.mock.calls.find(
    (c) => typeof c[0] === 'string' && c[0].includes('putio_transfer_progress')
  );
  if (!call) throw new Error('no UPDATE touching putio_transfer_progress was issued');
  return call[1][3];
};

const progressEvents = () =>
  mockedBroadcast.mock.calls.filter((c) => c[0] === 'transfer:progress');

describe('POST /tv-requests/episodes/:requestId/download — progress scale', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedJackettConfig.mockResolvedValue({ url: '', apiKey: '' });
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, status, title')) {
        return {
          rows: [{
            id: REQUEST_ID, status: 'wanted', title: 'Breaking Bad S01E01',
            season_number: 1, episode_number: 1
          }]
        };
      }
      return { rows: [] };
    });
  });

  describe('linking to an already-running transfer (the overflow path)', () => {
    beforeEach(() => {
      mockedPutio.addTransfer.mockRejectedValue(
        new PutioTransferAlreadyExistsError('already added', IN_FLIGHT_TRANSFER.id)
      );
      mockedPutio.getTransfer.mockResolvedValue(IN_FLIGHT_TRANSFER);
    });

    it('writes percent_done unscaled, within the DECIMAL(5,2) range', async () => {
      await getDownloadHandler()(makeRequest(), createMockResponse());

      expect(progressWrittenToDb()).toBe(45);
    });

    it('broadcasts unscaled progress to the client progress bar', async () => {
      await getDownloadHandler()(makeRequest(), createMockResponse());

      expect(progressEvents()).toHaveLength(1);
      expect(progressEvents()[0][1]).toMatchObject({
        progress: 45,
        completionProgress: 30
      });
    });

    it('returns unscaled progress in the response body', async () => {
      const res = createMockResponse();
      await getDownloadHandler()(makeRequest(), res);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ transfer: expect.objectContaining({ progress: 45 }) })
      );
    });
  });

  describe('starting a fresh magnet transfer', () => {
    it('writes and broadcasts percent_done unscaled', async () => {
      mockedPutio.addTransfer.mockResolvedValue(IN_FLIGHT_TRANSFER);
      const res = createMockResponse();

      await getDownloadHandler()(makeRequest(), res);

      expect(progressWrittenToDb()).toBe(45);
      expect(progressEvents()[0][1]).toMatchObject({ progress: 45 });
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ transfer: expect.objectContaining({ progress: 45 }) })
      );
    });
  });

  describe('starting a transfer from a Jackett torrent file', () => {
    it('writes and broadcasts percent_done unscaled', async () => {
      mockedJackettConfig.mockResolvedValue({ url: 'http://jackett:9117', apiKey: 'k' });
      // spyOn, not `global.fetch = ...`: jest.config sets restoreMocks, which
      // undoes a spy but cannot undo a direct assignment to a global. A plain
      // assignment would leave `fetch` stubbed for the rest of the file, and
      // resetMocks would then strip its implementation — so the next test to
      // reach fetch would get `undefined` back and die on `.ok`.
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(8)
        // `Response` alone would resolve to Express's, imported at the top of
        // this file — qualify it to get the fetch one.
      } as unknown as globalThis.Response);
      mockedPutio.addTransferFromBuffer.mockResolvedValue(IN_FLIGHT_TRANSFER);
      const res = createMockResponse();

      await getDownloadHandler()(makeRequest('http://jackett:9117/dl/tracker/abc'), res);

      expect(progressWrittenToDb()).toBe(45);
      expect(progressEvents()[0][1]).toMatchObject({ progress: 45 });
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ transfer: expect.objectContaining({ progress: 45 }) })
      );
    });
  });

  describe('clamping', () => {
    it('caps an out-of-range percent_done at 100 rather than overflowing', async () => {
      mockedPutio.addTransfer.mockResolvedValue({ ...IN_FLIGHT_TRANSFER, percent_done: 140 });

      await getDownloadHandler()(makeRequest(), createMockResponse());

      expect(progressWrittenToDb()).toBe(100);
    });

    it('keeps a sub-1% value as a percent, not a fraction to be inflated', async () => {
      mockedPutio.addTransfer.mockResolvedValue({ ...IN_FLIGHT_TRANSFER, percent_done: 0.92 });

      await getDownloadHandler()(makeRequest(), createMockResponse());

      expect(progressWrittenToDb()).toBe(0.92);
    });
  });
});
