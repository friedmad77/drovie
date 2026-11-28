import type { Request, Response, NextFunction } from 'express';

// GET /movie-requests/downloading must report put.io-finished-but-never-on-Plex
// movies, so the cards can stop drawing a "download complete" checkmark.

jest.mock('../../../../shared/database/db', () => ({
  pool: {
    query: jest.fn(),
  },
}));

jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (req: Request & { user?: unknown }, _res: Response, next: NextFunction) => {
    req.user = (globalThis as unknown as { __testUser?: unknown }).__testUser;
    next();
  },
  requireAdmin: (_req: Request, _res: Response, next: NextFunction) => next(),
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
  }),
}));

jest.mock('../../../external-services/services/putioService', () => ({
  __esModule: true,
  default: {},
  PutioTransferAlreadyExistsError: class PutioTransferAlreadyExistsError extends Error {},
}));
jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn(), getAllSettings: jest.fn() },
}));
jest.mock('../../../admin/services/emailService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../services/availabilityService', () => ({
  __esModule: true,
  getAvailabilityService: () => ({}),
}));
jest.mock('../../../admin/services/auditLogService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../../shared/services/sseManager', () => ({
  __esModule: true,
  sseManager: { broadcast: jest.fn() },
}));
jest.mock('../../../external-services/services/fanartService', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../../../external-services/services/transferStateTracker', () => ({
  transferStateTracker: { getStallStateByTransferId: jest.fn(() => new Map()) },
}));

jest.mock('../../../acquisition/radarrQueueMonitor', () => ({
  radarrQueueMonitor: { getActiveSnapshots: () => [{ requestId: '9', speed: 4096 }] },
}));

const routerModule = require('../requests');
const { pool } = require('../../../../shared/database/db');

const { transferStateTracker } = require('../../../external-services/services/transferStateTracker');

const mockQuery = pool.query as jest.Mock;
const router = routerModule.default ?? routerModule;

const createMockResponse = (): Response => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
};

const getDownloadingHandler = (): Function => {
  const layer = router.stack.find(
    (l: any) => l.route?.path === '/downloading' && l.route?.methods?.get
  );
  if (!layer) throw new Error('GET /downloading not found');
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

const movieRow = (overrides: Record<string, unknown>) => ({
  id: 7, tmdb_id: 1, title: 'Heat', status: 'acquiring', putio_transfer_id: 99,
  putio_transfer_progress: '100', requester_name: 'dave', ...overrides
});

describe('GET /movie-requests/downloading — putioTransfer.plexMissing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (transferStateTracker.getStallStateByTransferId as jest.Mock).mockReturnValue(new Map());
  });

  it('selects the shared plex-missing expression', async () => {
    mockQuery.mockResolvedValue({ rows: [] });

    await getDownloadingHandler()({} as Request, createMockResponse());

    expect(mockQuery.mock.calls[0][0]).toMatch(/AS plex_missing/);
  });

  it('passes the flag through, defaulting to false', async () => {
    mockQuery.mockResolvedValue({ rows: [movieRow({ plex_missing: true }), movieRow({ id: 8, plex_missing: null })] });
    const res = createMockResponse();

    await getDownloadingHandler()({} as Request, res);

    const movies = (res.json as jest.Mock).mock.calls[0][0];
    expect(movies.map((m: any) => m.putioTransfer.plexMissing)).toEqual([true, false]);
  });
});

describe('GET /movie-requests/downloading — putioTransfer.plexMismatch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (transferStateTracker.getStallStateByTransferId as jest.Mock).mockReturnValue(new Map());
  });

  it('joins the shared Plex-mismatch lookup', async () => {
    mockQuery.mockResolvedValue({ rows: [] });

    await getDownloadingHandler()({} as Request, createMockResponse());

    expect(mockQuery.mock.calls[0][0]).toMatch(/LEFT JOIN LATERAL[\s\S]*FROM plex_movies pm/);
    expect(mockQuery.mock.calls[0][0]).toMatch(/pmm\.mismatch_title/);
  });

  it('reports what Plex matched, or null', async () => {
    mockQuery.mockResolvedValue({ rows: [
      movieRow({ mismatch_title: 'The Runner', mismatch_year: 2026, mismatch_tmdb_id: 1386315 }),
      movieRow({ id: 8, mismatch_title: null, mismatch_year: null, mismatch_tmdb_id: null }),
    ] });
    const res = createMockResponse();

    await getDownloadingHandler()({} as Request, res);

    const movies = (res.json as jest.Mock).mock.calls[0][0];
    expect(movies.map((m: any) => m.putioTransfer.plexMismatch)).toEqual([
      { title: 'The Runner', year: 2026, tmdbId: 1386315 },
      null,
    ]);
  });
});

describe('GET /movie-requests/downloading — Radarr rows (PLX-222)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (transferStateTracker.getStallStateByTransferId as jest.Mock).mockReturnValue(new Map());
  });

  it('fills the progress fields from Radarr\'s reading, with a null transfer id', async () => {
    mockQuery.mockResolvedValue({ rows: [
      movieRow({ plex_missing: false, acquisition_provider: 'putio' }),
      movieRow({
        id: 9, putio_transfer_id: null, putio_transfer_progress: null, acquisition_provider: 'radarr',
        provider_progress: '42.50', provider_status: 'downloading', provider_size_bytes: '2000',
        provider_size_left_bytes: '1150', provider_eta_seconds: 300, provider_updated_at: '2026-11-14T19:00:00Z',
      }),
    ] });
    const res = createMockResponse();

    await getDownloadingHandler()({} as Request, res);

    const [putio, radarr] = (res.json as jest.Mock).mock.calls[0][0];
    expect(putio.provider).toBe('putio');
    expect(radarr).toMatchObject({
      provider: 'radarr',
      id: 9,
      putioTransfer: {
        id: null, status: 'downloading', progress: 42.5, speed: 4096, eta: 300,
        sizeBytes: 2000, sizeLeftBytes: 1150, isStalled: false, plexMissing: false, plexMismatch: null,
      },
    });
  });
});
