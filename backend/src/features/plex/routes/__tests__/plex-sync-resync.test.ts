/// <reference types="jest" />

import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';

const mockSyncSingleItem = jest.fn();
const mockPoolQuery = jest.fn();

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: (...args: unknown[]) => mockPoolQuery(...args) },
}));

jest.mock('../../services/plexSyncService', () => ({
  __esModule: true,
  createPlexSyncService: () => ({
    syncSingleItem: (rk: string, kind: string, force?: boolean) => mockSyncSingleItem(rk, kind, force),
    getStatus: () => ({ isRunning: false }),
  }),
}));

let isAdmin = true;
jest.mock('../../../../shared/middleware/auth', () => ({
  __esModule: true,
  authenticateToken: (req: Request & { user?: unknown }, _res: Response, next: NextFunction) => {
    (req as { user?: unknown }).user = { id: 1, isAdmin };
    next();
  },
  requireAdmin: (req: Request & { user?: { isAdmin?: boolean } }, res: Response, next: NextFunction) => {
    if (req.user?.isAdmin) return next();
    return res.status(403).json({ error: 'Forbidden' });
  },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
  }),
}));

jest.mock('../../../../shared/utils/httpUtils', () => ({
  convertHttpToHttps: (url: string | null) => url,
}));

jest.mock('../../../personalization/services/forYouAggregator', () => ({
  __esModule: true,
  default: { invalidate: jest.fn() },
}));

import plexSyncRoutes from '../plex-sync';

const app = express();
app.use(express.json());
app.use('/api/plex-sync', plexSyncRoutes);

describe('POST /api/plex-sync/items/:kind/:ratingKey/resync', () => {
  beforeEach(() => {
    mockSyncSingleItem.mockReset();
    mockPoolQuery.mockReset();
    isAdmin = true;
  });

  it('returns refreshed row for a movie', async () => {
    mockSyncSingleItem.mockResolvedValueOnce(undefined);
    mockPoolQuery.mockResolvedValueOnce({
      rows: [{
        poster_url: 'http://pms/poster?token',
        thumb_url: 'http://pms/thumb?token',
        art_url: 'http://pms/art?token',
        background_square_url: 'http://pms/squareArt?token',
        clearlogo_url: 'http://pms/clearLogo?token',
      }],
    });

    const res = await request(app)
      .post('/api/plex-sync/items/movie/52432/resync')
      .send({});

    expect(res.status).toBe(200);
    expect(mockSyncSingleItem).toHaveBeenCalledWith('52432', 'movie', true);
    expect(res.body).toEqual({
      poster_url: 'http://pms/poster?token',
      thumb_url: 'http://pms/thumb?token',
      art_url: 'http://pms/art?token',
      background_square_url: 'http://pms/squareArt?token',
      clearlogo_url: 'http://pms/clearLogo?token',
    });
  });

  it('returns refreshed row for a show', async () => {
    mockSyncSingleItem.mockResolvedValueOnce(undefined);
    mockPoolQuery.mockResolvedValueOnce({
      rows: [{
        poster_url: 'p', thumb_url: 't', art_url: 'a',
        background_square_url: 's', clearlogo_url: 'l',
      }],
    });

    const res = await request(app)
      .post('/api/plex-sync/items/show/9999/resync')
      .send({});

    expect(res.status).toBe(200);
    expect(mockSyncSingleItem).toHaveBeenCalledWith('9999', 'show', true);
  });

  it('returns 400 for unknown kind', async () => {
    const res = await request(app)
      .post('/api/plex-sync/items/episode/52432/resync')
      .send({});

    expect(res.status).toBe(400);
    expect(mockSyncSingleItem).not.toHaveBeenCalled();
  });

  it('returns 404 when row is missing after sync', async () => {
    mockSyncSingleItem.mockResolvedValueOnce(undefined);
    mockPoolQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/plex-sync/items/movie/52432/resync')
      .send({});

    expect(res.status).toBe(404);
  });

  it('returns 502 when Plex sync throws', async () => {
    mockSyncSingleItem.mockRejectedValueOnce(new Error('Plex unreachable'));

    const res = await request(app)
      .post('/api/plex-sync/items/movie/52432/resync')
      .send({});

    expect(res.status).toBe(502);
  });

  it('returns 403 for non-admin', async () => {
    isAdmin = false;
    const res = await request(app)
      .post('/api/plex-sync/items/movie/52432/resync')
      .send({});

    expect(res.status).toBe(403);
    expect(mockSyncSingleItem).not.toHaveBeenCalled();
  });
});
