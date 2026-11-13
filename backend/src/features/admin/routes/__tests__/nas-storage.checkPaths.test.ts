/// <reference types="jest" />

/**
 * Settings › Storage can check its folders after setup is complete. The setup
 * wizard's check locks once setup finishes, so this is the only way an admin
 * (often running Drovie in a VM) can confirm the container sees their media.
 */

import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }),
}));
jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../services/nasStorageService', () => ({
  __esModule: true,
  default: {},
  NASScanInProgressError: class extends Error {},
}));

import router from '../nas-storage';

const app = express();
app.use(express.json());
app.use('/api/nas-storage', router);

describe('POST /api/nas-storage/check-paths', () => {
  let media: string;

  beforeAll(async () => {
    media = await fs.mkdtemp(path.join(os.tmpdir(), 'media-'));
    await fs.mkdir(path.join(media, 'Movies'));
    await fs.mkdir(path.join(media, 'TV'));
  });

  afterAll(async () => {
    await fs.rm(media, { recursive: true, force: true });
  });

  it('reports each folder that exists and can be read', async () => {
    const res = await request(app).post('/api/nas-storage/check-paths').send({
      moviesPath: `${media}/Movies/`, tvPath: `${media}/TV`, otherPath: media,
    });

    expect(res.status).toBe(200);
    expect(res.body.checks).toEqual([
      { library: 'movies', path: `${media}/Movies`, ok: true, problem: null },
      { library: 'tv', path: `${media}/TV`, ok: true, problem: null },
      { library: 'other', path: media, ok: true, problem: null },
    ]);
    expect(typeof res.body.detectedCapacityGb === 'number' || res.body.detectedCapacityGb === null).toBe(true);
  });

  it('explains a folder the container cannot see, mentioning the VM case', async () => {
    const res = await request(app).post('/api/nas-storage/check-paths').send({
      moviesPath: `${media}/Films`, tvPath: 'TV',
    });

    expect(res.status).toBe(200);
    expect(res.body.checks).toHaveLength(2);
    expect(res.body.checks[0]).toMatchObject({ library: 'movies', ok: false });
    expect(res.body.checks[0].problem).toMatch(/doesn't exist in the container[\s\S]*VM/);
    expect(res.body.checks[1]).toMatchObject({ library: 'tv', ok: false });
    expect(res.body.checks[1].problem).toMatch(/starting with \//);
    expect(res.body.detectedCapacityGb).toBeNull();
  });
});
