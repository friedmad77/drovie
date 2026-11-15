import type { Request, Response } from 'express';

// The settings page's put.io folder picker: browse and create.

jest.mock('../../services/putioService', () => ({
  __esModule: true,
  default: { isConfigured: jest.fn(), listFolders: jest.fn(), createFolder: jest.fn() },
  PutioTransferAlreadyExistsError: class extends Error {}
}));
jest.mock('../../../../shared/database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../../shared/services/sseManager', () => ({ sseManager: { broadcast: jest.fn() } }));
jest.mock('../../../admin/services/settingsService', () => ({ __esModule: true, default: { updateSetting: jest.fn() } }));
jest.mock('p-limit', () => ({ __esModule: true, default: () => (fn: () => unknown) => fn() }));
jest.mock('../../services/transferStateTracker', () => ({ transferStateTracker: {} }));
jest.mock('../../../tv-shows/services/tvShowCacheService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/putioTransferRelease', () => ({ releaseTransferIfUnused: jest.fn() }));

import putioRoutes from '../putio';
import putioService from '../../services/putioService';
import settingsService from '../../../admin/services/settingsService';

const mocked = putioService as jest.Mocked<typeof putioService>;
const settings = settingsService as jest.Mocked<typeof settingsService>;

const res = (): Response => {
  const r: Partial<Response> = {};
  r.status = jest.fn().mockReturnValue(r);
  r.json = jest.fn().mockReturnValue(r);
  return r as Response;
};

const handler = (path: string): Function => {
  const layer = (putioRoutes as any).stack.find(
    (l: any) => l.route?.path === path && l.route?.methods?.post
  );
  return layer.route.stack[layer.route.stack.length - 1].handle as Function;
};

const req = (body: Record<string, unknown>) => ({ body } as Request);

describe('POST /api/putio/folders/browse', () => {
  beforeEach(() => jest.clearAllMocks());

  it('asks for a token first when none is saved or typed', async () => {
    mocked.isConfigured.mockResolvedValue(false);
    const r = res();
    await handler('/folders/browse')(req({}), r);
    expect(r.status).toHaveBeenCalledWith(400);
    expect(mocked.listFolders).not.toHaveBeenCalled();
  });

  it('lists the root by default with the saved token', async () => {
    mocked.isConfigured.mockResolvedValue(true);
    const listing = { folder: { id: 0, name: '' }, path: [], folders: [{ id: 7, name: 'Drovie' }] };
    mocked.listFolders.mockResolvedValue(listing);
    const r = res();
    await handler('/folders/browse')(req({}), r);
    expect(mocked.listFolders).toHaveBeenCalledWith(0, undefined);
    expect(r.json).toHaveBeenCalledWith({ success: true, ...listing });
  });

  it('uses a typed token, but not the masked placeholder', async () => {
    mocked.listFolders.mockResolvedValue({ folder: { id: 7, name: 'Drovie' }, path: [{ id: 7, name: 'Drovie' }], folders: [] });
    await handler('/folders/browse')(req({ parentId: '7', oauthToken: ' typed ' }), res());
    expect(mocked.listFolders).toHaveBeenCalledWith(7, 'typed');
    expect(mocked.isConfigured).not.toHaveBeenCalled();

    mocked.isConfigured.mockResolvedValue(true);
    await handler('/folders/browse')(req({ parentId: 7, oauthToken: '••••••••' }), res());
    expect(mocked.listFolders).toHaveBeenLastCalledWith(7, undefined);
  });

  it('refuses a folder id that is not a number', async () => {
    const r = res();
    await handler('/folders/browse')(req({ parentId: 'abc' }), r);
    expect(r.status).toHaveBeenCalledWith(400);
    expect(mocked.listFolders).not.toHaveBeenCalled();
  });

  it('passes a put.io failure on as 502', async () => {
    mocked.isConfigured.mockResolvedValue(true);
    mocked.listFolders.mockRejectedValue(new Error('Invalid token'));
    const r = res();
    await handler('/folders/browse')(req({}), r);
    expect(r.status).toHaveBeenCalledWith(502);
    expect(r.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Invalid token' }));
  });
});

describe('POST /api/putio/folders', () => {
  beforeEach(() => jest.clearAllMocks());

  it('creates the folder and returns it without saving any setting', async () => {
    mocked.isConfigured.mockResolvedValue(true);
    mocked.createFolder.mockResolvedValue({ id: 4242, name: 'Drovie' } as any);
    const r = res();
    await handler('/folders')(req({ name: ' Drovie ', parentId: 0 }), r);
    expect(mocked.createFolder).toHaveBeenCalledWith('Drovie', 0, undefined);
    expect(r.json).toHaveBeenCalledWith({ success: true, folder: { id: 4242, name: 'Drovie' } });
    expect(settings.updateSetting).not.toHaveBeenCalled();
  });

  it.each([[''], ['   '], ['a/b'], ['x'.repeat(256)]])('refuses the name %j', async (name) => {
    const r = res();
    await handler('/folders')(req({ name }), r);
    expect(r.status).toHaveBeenCalledWith(400);
    expect(mocked.createFolder).not.toHaveBeenCalled();
  });

  it('passes a put.io failure on as 502', async () => {
    mocked.isConfigured.mockResolvedValue(true);
    mocked.createFolder.mockRejectedValue(new Error('Failed to create folder: quota'));
    const r = res();
    await handler('/folders')(req({ name: 'Drovie' }), r);
    expect(r.status).toHaveBeenCalledWith(502);
  });
});
