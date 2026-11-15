/// <reference types="jest" />

/**
 * Characterization tests for the two "admin picks a release" download routes:
 *
 *   POST /api/movie-requests/:id/download
 *   POST /api/tv-requests/episodes/:requestId/download
 *
 * They pin what each route writes, broadcasts and answers on every put.io path
 * (magnet, Jackett torrent file, transfer already exists with and without a
 * readable transfer, failure), so the move of put.io behind the acquisition
 * provider interface (PLX-218) can be checked for no behaviour change.
 */

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (req: Request & { user?: unknown }, _res: Response, next: NextFunction) => {
    req.user = { id: 1, username: 'dave', isAdmin: true };
    next();
  },
  requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(), serviceDebug: jest.fn(),
  }),
}));

jest.mock('../../../external-services/services/putioService', () => ({
  __esModule: true,
  default: {
    isConfigured: jest.fn(),
    addTransfer: jest.fn(),
    addTransferFromBuffer: jest.fn(),
    getTransfer: jest.fn(),
  },
  PutioTransferAlreadyExistsError: class PutioTransferAlreadyExistsError extends Error {
    constructor(message: string, public existingTransferId: number) {
      super(message);
      this.name = 'PutioTransferAlreadyExistsError';
    }
  },
}));

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: {
    getJackettConfig: jest.fn(),
    getSetting: jest.fn(),
    getAllSettings: jest.fn(),
    isJackettConfigured: jest.fn(),
    getDownloadProvider: jest.fn().mockResolvedValue('putio'),
  },
}));
jest.mock('../../../admin/services/emailService', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => jest.fn().mockResolvedValue(undefined) }),
}));
jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => jest.fn().mockResolvedValue(undefined) }),
}));
jest.mock('../../services/availabilityService', () => ({
  __esModule: true,
  TorrentSearchNotConfiguredError: class extends Error {},
  getAvailabilityService: jest.fn(),
}));
jest.mock('../../../admin/services/auditLogService', () => ({
  __esModule: true,
  default: { extractRequestContext: () => ({}), logEventDirect: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));
jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: { getMovieImages: jest.fn().mockResolvedValue(null) },
}));
jest.mock('../../../external-services/services/transferStateTracker', () => ({
  transferStateTracker: {
    getStallStateByTransferId: jest.fn(() => new Map()),
    track: jest.fn(),
    untrack: jest.fn(),
  },
}));
jest.mock('../../../torrents/utils/screenerFlag', () => ({
  syncScreenerFlag: jest.fn().mockResolvedValue(undefined),
}));

const movieRoutes = require('../requests').default;
const tvRoutes = require('../../../tv-shows/routes/tv-show-requests').default;
const { pool } = require('../../../../shared/database/db');
const { sseManager } = require('../../../../shared/services/sseManager');
const settingsService = require('../../../admin/services/settingsService').default;
const putioModule = require('../../../external-services/services/putioService');
const { syncScreenerFlag } = require('../../../torrents/utils/screenerFlag');

const putio = putioModule.default as Record<string, jest.Mock>;
const AlreadyExists = putioModule.PutioTransferAlreadyExistsError;
const mockQuery = pool.query as jest.Mock;
const mockBroadcast = sseManager.broadcast as jest.Mock;

const app = express();
app.use(express.json());
app.use('/api/movie-requests', movieRoutes);
app.use('/api/tv-requests', tvRoutes);

const TRANSFER = { id: 9001, status: 'DOWNLOADING', percent_done: 12, completion_percent: 5, down_speed: 3000, name: 'Fight.Club.1999.1080p' };

type Kind = 'movie' | 'episode';
const ROUTES: Array<{ kind: Kind; path: string; filename: string; title: string }> = [
  { kind: 'movie', path: '/api/movie-requests/7/download', filename: 'request-7.torrent', title: 'Fight Club' },
  { kind: 'episode', path: '/api/tv-requests/episodes/7/download', filename: 'episode-7.torrent', title: 'Breaking Bad S01E01' },
];

function rowFor(kind: Kind, status = 'wanted') {
  return kind === 'movie'
    ? { id: '7', status, title: 'Fight Club' }
    : { id: '7', status, title: 'Breaking Bad S01E01', season_number: 1, episode_number: 1 };
}

function primeRequest(kind: Kind, status = 'wanted') {
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT id, status, title')) return { rows: [rowFor(kind, status)] };
    return { rows: [] };
  });
}

const updates = () => mockQuery.mock.calls.filter(([sql]) => typeof sql === 'string' && sql.includes('UPDATE requests'));
const progressEvents = () => mockBroadcast.mock.calls.filter(([event]) => event === 'transfer:progress');

beforeEach(() => {
  jest.clearAllMocks();
  settingsService.getJackettConfig.mockResolvedValue({ url: 'http://jackett:9117', apiKey: 'k' });
});

describe.each(ROUTES)('$kind manual download', ({ kind, path, filename, title }) => {
  it('requires a magnet URI', async () => {
    primeRequest(kind);
    const res = await request(app).post(path).send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Magnet URI is required' });
  });

  it('404s for an unknown request', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await request(app).post(path).send({ magnetUri: 'magnet:?xt=urn:btih:abc' });
    expect(res.status).toBe(404);
    expect(putio.addTransfer).not.toHaveBeenCalled();
  });

  it('refuses a request that is not wanted', async () => {
    primeRequest(kind, 'acquiring');
    const res = await request(app).post(path).send({ magnetUri: 'magnet:?xt=urn:btih:abc' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Cannot start download. Request status is 'acquiring', expected 'wanted'");
    expect(putio.addTransfer).not.toHaveBeenCalled();
  });

  it('adds a magnet transfer, marks the request acquiring and broadcasts progress', async () => {
    primeRequest(kind);
    putio.addTransfer.mockResolvedValue(TRANSFER);

    const res = await request(app).post(path).send({ magnetUri: 'magnet:?xt=urn:btih:abc', torrentTitle: 'Fight.Club.CAM' });

    expect(putio.addTransfer).toHaveBeenCalledWith('magnet:?xt=urn:btih:abc');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Download started successfully',
      transfer: { id: 9001, status: 'DOWNLOADING', progress: 12 },
    });
    expect(updates()).toHaveLength(1);
    const [sql, params] = updates()[0];
    expect(sql).toContain("status = 'acquiring'");
    expect(sql).toContain('putio_transfer_added_at = CURRENT_TIMESTAMP');
    expect(sql).toContain("acquisition_provider = 'putio'");
    expect(params).toEqual(['7', 9001, 'DOWNLOADING', 12, 'Fight.Club.1999.1080p']);
    expect(progressEvents()).toHaveLength(1);
    expect(progressEvents()[0][1]).toMatchObject({
      requestId: '7', title, transferId: 9001, status: 'DOWNLOADING',
      progress: 12, completionProgress: null, speed: 3000, eta: null,
    });
    if (kind === 'movie') {
      expect(syncScreenerFlag).toHaveBeenCalledWith(pool, '7', 'Fight.Club.CAM');
    }
  });

  it('does not persist a blank transfer name', async () => {
    primeRequest(kind);
    putio.addTransfer.mockResolvedValue({ ...TRANSFER, name: '   ' });
    await request(app).post(path).send({ magnetUri: 'magnet:?xt=urn:btih:abc' });
    expect(updates()[0][1][4]).toBeNull();
  });

  it('uploads a Jackett link as a torrent file', async () => {
    primeRequest(kind);
    putio.addTransferFromBuffer.mockResolvedValue(TRANSFER);
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new TextEncoder().encode('torrent-bytes').buffer,
    } as unknown as globalThis.Response);

    const res = await request(app).post(path).send({ magnetUri: 'http://jackett:9117/dl/abc' });

    expect(global.fetch).toHaveBeenCalledWith('http://jackett:9117/dl/abc', expect.anything());
    expect(putio.addTransferFromBuffer).toHaveBeenCalledWith(expect.any(Buffer), filename);
    expect(putio.addTransfer).not.toHaveBeenCalled();
    expect(res.body.message).toBe('Download started successfully');
    expect(updates()[0][1]).toEqual(['7', 9001, 'DOWNLOADING', 12, 'Fight.Club.1999.1080p']);
    expect(progressEvents()).toHaveLength(1);
  });

  it('relinks a transfer that already exists', async () => {
    primeRequest(kind);
    putio.addTransfer.mockRejectedValue(new AlreadyExists('exists', 9001));
    putio.getTransfer.mockResolvedValue(TRANSFER);

    const res = await request(app).post(path).send({ magnetUri: 'magnet:?xt=urn:btih:abc' });

    expect(putio.getTransfer).toHaveBeenCalledWith(9001);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Download already in progress',
      transfer: { id: 9001, status: 'DOWNLOADING', progress: 12 },
    });
    expect(updates()[0][1]).toEqual(['7', 9001, 'DOWNLOADING', 12, 'Fight.Club.1999.1080p']);
    expect(progressEvents()[0][1]).toMatchObject({ transferId: 9001, completionProgress: 5 });
  });

  it("falls back to the known id with status reset to 'DOWNLOADING' when the transfer can't be read", async () => {
    primeRequest(kind);
    putio.addTransfer.mockRejectedValue(new AlreadyExists('exists', 9001));
    putio.getTransfer.mockRejectedValue(new Error('boom'));

    const res = await request(app).post(path).send({ magnetUri: 'magnet:?xt=urn:btih:abc' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Download already in progress',
      transfer: { id: 9001, status: 'DOWNLOADING', progress: 0 },
    });
    const [sql, params] = updates()[0];
    expect(sql).toContain("putio_transfer_status = 'DOWNLOADING'");
    expect(sql).toContain("acquisition_provider = 'putio'");
    expect(params).toEqual(['7', 9001, null]);
    expect(progressEvents()).toHaveLength(0);
  });
});

describe('failure responses', () => {
  // Both routes now share one Jackett download helper, so a failed fetch reads
  // the same for movies and episodes (the episode route used to report the
  // bare status without the "Failed to download torrent file:" prefix).
  it.each(ROUTES)('$kind: reports a failed Jackett download', async ({ kind, path }) => {
    primeRequest(kind);
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 404 } as unknown as globalThis.Response);
    const res = await request(app).post(path).send({ magnetUri: 'http://jackett:9117/dl/abc' });
    const expectedDetails = 'Failed to download torrent file: Failed to download torrent from Jackett: 404';
    expect(res.body.details).toBe(expectedDetails);
    expect(putio.addTransferFromBuffer).not.toHaveBeenCalled();
    expect(updates()).toHaveLength(0);
  });

  it('movie: categorizes put.io errors', async () => {
    primeRequest('movie');
    putio.addTransfer.mockRejectedValue(new Error('Put.io OAuth token not configured'));
    const res = await request(app).post('/api/movie-requests/7/download').send({ magnetUri: 'magnet:?xt=urn:btih:abc' });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: 'Put.io service not configured',
      details: 'Put.io OAuth token is missing or invalid. Please check the admin settings.',
    });
    expect(updates()).toHaveLength(0);
  });

  it('episode: answers 500 with the error message', async () => {
    primeRequest('episode');
    putio.addTransfer.mockRejectedValue(new Error('network down'));
    const res = await request(app).post('/api/tv-requests/episodes/7/download').send({ magnetUri: 'magnet:?xt=urn:btih:abc' });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to start download', details: 'network down' });
    expect(updates()).toHaveLength(0);
  });
});
