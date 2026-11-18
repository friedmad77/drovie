/// <reference types="jest" />

/** /api/updates (PLX-367, PLX-371): admin-only; saving a channel or pin only stores it. */

import express from 'express';
import request from 'supertest';

jest.mock('../../../../shared/middleware/auth', () => ({
  authenticateToken: (_req: unknown, _res: unknown, next: () => void) => next(),
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const store: Record<string, string> = { update_check_enabled: 'true', update_channel: '', update_pin: '' };
const query = async (sql: string, params: unknown[]) => {
  if (sql.startsWith('SELECT key, value FROM settings')) {
    return { rows: (params[0] as string[]).filter((k) => k in store).map((key) => ({ key, value: store[key] })) };
  }
  if (sql.includes('INSERT INTO settings')) {
    store[params[0] as string] = params[1] as string;
    return { rows: [] };
  }
  throw new Error(`unexpected SQL: ${sql}`);
};
jest.mock('../../../../shared/database/db', () => ({ pool: { query: (sql: string, params: unknown[]) => query(sql, params) } }));

import updatesRouter from '../updates';
import * as updates from '../../services/updateService';

const app = () => express().use(express.json()).use('/api/updates', updatesRouter);

describe('/api/updates', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.DROVIE_CHANNEL = 'nightly';
    process.env.APP_VERSION = 'edge';
    process.env.DROVIE_UPDATES_APPLIED_BY = 'deploy';
    Object.assign(store, { update_channel: '', update_pin: '' });
    jest.spyOn(updates, 'refresh').mockResolvedValue(null);
  });
  afterEach(() => { process.env = { ...env }; jest.restoreAllMocks(); });

  it('reports the build, the target and who applies it', async () => {
    const res = await request(app()).get('/api/updates');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      current: { version: 'edge', channel: 'nightly' },
      desired: { channel: null, pin: null, effectiveChannel: 'nightly', target: 'nightly' },
      appliedBy: 'deploy',
      checkEnabled: true,
    });
  });

  it('stores a channel and a pin', async () => {
    const res = await request(app()).put('/api/updates/desired').send({ channel: 'beta', pin: 'v0.9.0-beta.1' });
    expect(res.status).toBe(200);
    expect(store).toMatchObject({ update_channel: 'beta', update_pin: '0.9.0-beta.1' });
    expect(res.body.desired.target).toBe('0.9.0-beta.1');
  });

  it('unpinning clears the pin', async () => {
    store.update_pin = '0.8.0';
    await request(app()).put('/api/updates/desired').send({ channel: null, pin: null });
    expect(store.update_pin).toBe('');
    const res = await request(app()).get('/api/updates/desired');
    expect(res.body.target).toBe('nightly');
  });

  it.each([
    [{ channel: 'weekly' }, /stable, beta, nightly or edge/],
    [{ pin: 'latest' }, /is a channel/],
    [{ pin: '$(reboot)' }, /A pin is a version/],
    [{ pin: 42 }, /must be a string/],
  ])('refuses %p and saves nothing', async (body, error) => {
    const res = await request(app()).put('/api/updates/desired').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(error);
    expect(store).toMatchObject({ update_channel: '', update_pin: '' });
  });

  it('refuses a pin the last check knows is older than this build', async () => {
    jest.spyOn(updates, 'cachedCheck').mockReturnValue({
      channel: 'stable', checkedAt: null, error: null, latest: null, updateAvailable: false, nightlyCommits: [], behindBy: null, channels: { stable: null, beta: null, nightly: null, edge: null },
      releases: [{ version: '0.7.3', name: '', prerelease: false, publishedAt: null, url: '', notes: '', older: true }],
    });
    const res = await request(app()).put('/api/updates/desired').send({ channel: 'stable', pin: '0.7.3' });
    expect(res.status).toBe(409);
    expect(store.update_pin).toBe('');
  });
});
