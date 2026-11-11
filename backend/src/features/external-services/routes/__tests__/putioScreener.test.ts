import type { Request, Response } from 'express';

// --- Mock the dependency graph the put.io router pulls in at import time ---

// Keep a real-ish "already exists" error class so `instanceof` checks in the
// route resolve against the same symbol the route imports.
class FakePutioTransferAlreadyExistsError extends Error {
  existingTransferId: number;
  constructor(message: string, existingTransferId: number) {
    super(message);
    this.name = 'PutioTransferAlreadyExistsError';
    this.existingTransferId = existingTransferId;
  }
}

jest.mock('../../services/putioService', () => ({
  __esModule: true,
  default: {
    isConfigured: jest.fn(),
    addTransfer: jest.fn(),
    getTransfer: jest.fn()
  },
  PutioTransferAlreadyExistsError: FakePutioTransferAlreadyExistsError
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

import putioRoutes from '../putio';
import putioService, { PutioTransferAlreadyExistsError } from '../../services/putioService';
import { pool } from '../../../../shared/database/db';

const mockedPutio = putioService as jest.Mocked<typeof putioService>;
const mockedQuery = (pool as unknown as { query: jest.Mock }).query;

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

// Pull the POST /requests/:requestId/add handler off the router stack.
const getAddHandler = (): Function => {
  const layer = (putioRoutes as any).stack.find(
    (l: any) => l.route?.path === '/requests/:requestId/add' && l.route?.methods?.post
  );
  if (!layer) throw new Error('add route not found');
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

// Find the is_screener UPDATE among the recorded pool.query calls, if any.
const findScreenerUpdate = (): unknown[] | undefined => {
  const call = mockedQuery.mock.calls.find(
    (c) => typeof c[0] === 'string' && c[0].includes('is_screener')
  );
  return call?.[1] as unknown[] | undefined;
};

describe('PUT.IO add route - screener auto-detection', () => {
  const requestId = 42;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedPutio.isConfigured.mockResolvedValue(true);

    // Default DB behaviour:
    //  1) SELECT request row (exists, status 'wanted')
    //  2) UPDATE requests ... RETURNING status -> 'acquiring'
    //  3) (optional) UPDATE requests SET is_screener
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, title, status FROM requests')) {
        return { rows: [{ id: requestId, title: 'Some Movie', status: 'wanted' }] };
      }
      if (sql.includes('putio_transfer_id') && sql.includes('RETURNING status')) {
        return { rows: [{ status: 'acquiring' }] };
      }
      return { rows: [] };
    });
  });

  it('flags as screener using the explicit body torrentTitle', async () => {
    mockedPutio.addTransfer.mockResolvedValue({
      id: 1, name: 'Some.Movie.2024.1080p.BluRay.x264-GROUP', status: 'DOWNLOADING'
    } as any);

    const req = {
      params: { requestId: String(requestId) },
      body: { url: 'magnet:?xt=urn:btih:abc', torrentTitle: 'Some.Movie.2024.DVDScr.x264-GROUP' }
    } as unknown as Request;
    const res = createMockResponse();

    await getAddHandler()(req, res);

    const params = findScreenerUpdate();
    expect(params).toEqual([requestId, true]);
  });

  it('clears the flag for a non-screener body torrentTitle (two-way)', async () => {
    mockedPutio.addTransfer.mockResolvedValue({
      id: 1, name: 'whatever', status: 'DOWNLOADING'
    } as any);

    const req = {
      params: { requestId: String(requestId) },
      body: { url: 'magnet:?xt=urn:btih:abc', torrentTitle: 'Some.Movie.2024.1080p.BluRay.x264-GROUP' }
    } as unknown as Request;
    const res = createMockResponse();

    await getAddHandler()(req, res);

    expect(findScreenerUpdate()).toEqual([requestId, false]);
  });

  it('falls back to the put.io transfer name when no body title is supplied', async () => {
    mockedPutio.addTransfer.mockResolvedValue({
      id: 1, name: 'Some.Movie.2024.DVDSCR.x264-GROUP', status: 'DOWNLOADING'
    } as any);

    const req = {
      params: { requestId: String(requestId) },
      body: { url: 'magnet:?xt=urn:btih:abc' } // PlexDrop sends only { url }
    } as unknown as Request;
    const res = createMockResponse();

    await getAddHandler()(req, res);

    expect(findScreenerUpdate()).toEqual([requestId, true]);
  });

  it('is a no-op (preserves manual flag) when the transfer name is the synthetic placeholder', async () => {
    // Simulate "transfer already exists" then details-unavailable fallback,
    // which yields the synthetic placeholder name.
    mockedPutio.addTransfer.mockRejectedValue(
      new PutioTransferAlreadyExistsError('exists', 999)
    );
    mockedPutio.getTransfer.mockResolvedValue(null);

    const req = {
      params: { requestId: String(requestId) },
      body: { url: 'magnet:?xt=urn:btih:abc' }
    } as unknown as Request;
    const res = createMockResponse();

    await getAddHandler()(req, res);

    expect(findScreenerUpdate()).toBeUndefined();
  });

  it('prefers the explicit body title over the transfer name', async () => {
    mockedPutio.addTransfer.mockResolvedValue({
      id: 1, name: 'Some.Movie.2024.1080p.BluRay.x264-GROUP', status: 'DOWNLOADING'
    } as any);

    const req = {
      params: { requestId: String(requestId) },
      body: { url: 'magnet:?xt=urn:btih:abc', torrentTitle: 'Some.Movie.2024.WEBSCR.x264' }
    } as unknown as Request;
    const res = createMockResponse();

    await getAddHandler()(req, res);

    expect(findScreenerUpdate()).toEqual([requestId, true]);
  });
});
