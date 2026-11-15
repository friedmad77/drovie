import type { Request, Response } from 'express';

// The settings page tests put.io the same way it tests Radarr and Sonarr:
// a typed but unsaved token is tested as typed, the masked placeholder
// means "use the saved one", and failures come back as a message.

jest.mock('../../services/putioService', () => ({
  __esModule: true,
  default: { isConfigured: jest.fn(), testConnection: jest.fn() },
  PutioTransferAlreadyExistsError: class extends Error {}
}));
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../shared/services/sseManager', () => ({ sseManager: { broadcast: jest.fn() } }));
jest.mock('../../../admin/services/settingsService', () => ({ __esModule: true, default: {} }));
jest.mock('p-limit', () => ({ __esModule: true, default: () => (fn: () => unknown) => fn() }));
jest.mock('../../services/transferStateTracker', () => ({ transferStateTracker: {} }));
jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/putioTransferRelease', () => ({ releaseTransferIfUnused: jest.fn() }));

import putioRoutes from '../putio';
import putioService from '../../services/putioService';

const mocked = putioService as jest.Mocked<typeof putioService>;

const res = (): Response => {
  const r: Partial<Response> = {};
  r.status = jest.fn().mockReturnValue(r);
  r.json = jest.fn().mockReturnValue(r);
  return r as Response;
};

const handler = (method: 'get' | 'post'): Function => {
  const layer = (putioRoutes as any).stack.find(
    (l: any) => l.route?.path === '/test' && l.route?.methods?.[method]
  );
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

describe('put.io connection test route', () => {
  it('tests a typed token without needing a saved one', async () => {
    mocked.isConfigured.mockResolvedValue(false);
    mocked.testConnection.mockResolvedValue({ success: true, username: 'dave' });
    const r = res();
    await handler('post')({ body: { oauthToken: ' typed ' } } as Request, r);
    expect(mocked.testConnection).toHaveBeenCalledWith('typed');
    expect(r.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, username: 'dave' }));
  });

  it('uses the saved token for the masked placeholder', async () => {
    mocked.isConfigured.mockResolvedValue(true);
    mocked.testConnection.mockResolvedValue({ success: true, username: 'dave' });
    await handler('post')({ body: { oauthToken: '••••••••' } } as Request, res());
    expect(mocked.testConnection).toHaveBeenCalledWith(undefined);
  });

  it('asks for a token when none is typed or saved', async () => {
    mocked.isConfigured.mockResolvedValue(false);
    const r = res();
    await handler('get')({ body: undefined } as unknown as Request, r);
    expect(r.status).toHaveBeenCalledWith(400);
    expect(r.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Add your put.io OAuth token first.' }));
    expect(mocked.testConnection).not.toHaveBeenCalled();
  });

  it('passes put.io\'s reason back as a 400', async () => {
    mocked.isConfigured.mockResolvedValue(true);
    mocked.testConnection.mockResolvedValue({ success: false, error: 'Put.io authentication failed', details: 'invalid_grant' });
    const r = res();
    await handler('post')({ body: {} } as Request, r);
    expect(r.status).toHaveBeenCalledWith(400);
    expect(r.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Put.io authentication failed: invalid_grant' }));
  });
});
