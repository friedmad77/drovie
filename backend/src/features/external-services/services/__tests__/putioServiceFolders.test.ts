// put.io answers /files/list and /files/create-folder at the top level of the
// body ({ files, parent, breadcrumbs } / { file }), not under `response`.

jest.mock('../../../admin/services/settingsService', () => ({
  __esModule: true,
  default: { getPutioConfig: jest.fn() }
}));

import putioService from '../putioService';
import settingsService from '../../../admin/services/settingsService';

const fetchMock = jest.fn();
const answer = (body: unknown) =>
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => body } as unknown as globalThis.Response);

beforeAll(() => { (global as any).fetch = fetchMock; });
beforeEach(() => {
  fetchMock.mockReset();
  (settingsService.getPutioConfig as jest.Mock).mockResolvedValue({ oauthToken: 'saved', timeout: 1000 });
});

describe('putioService.listFolders', () => {
  it('lists the root: folders only, sorted, no path', async () => {
    answer({
      status: 'OK',
      parent: { id: 0, name: 'Your Files', file_type: 'FOLDER' },
      breadcrumbs: [],
      files: [
        { id: 9, name: 'movies', file_type: 'FOLDER' },
        { id: 3, name: 'clip.mkv', file_type: 'VIDEO' },
        { id: 7, name: 'Drovie', file_type: 'FOLDER' },
      ],
    });
    const listing = await putioService.listFolders(0);
    expect(listing).toEqual({
      folder: { id: 0, name: '' },
      path: [],
      folders: [{ id: 7, name: 'Drovie' }, { id: 9, name: 'movies' }],
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/files/list?parent_id=0');
    expect(url).toContain('breadcrumbs=1');
    expect(init.headers.Authorization).toBe('Bearer saved');
  });

  it('builds the path from the breadcrumbs plus the folder itself', async () => {
    answer({
      status: 'OK',
      parent: { id: 12, name: 'TV', file_type: 'FOLDER' },
      breadcrumbs: [[0, 'Your Files'], [7, 'Drovie']],
      files: [],
    });
    const listing = await putioService.listFolders(12, 'typed');
    expect(listing.folder).toEqual({ id: 12, name: 'TV' });
    expect(listing.path).toEqual([{ id: 7, name: 'Drovie' }, { id: 12, name: 'TV' }]);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer typed');
  });

  it('throws when put.io refuses', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false, status: 404, statusText: 'Not Found',
      json: async () => ({ status: 'ERROR', error: 'File not found' }),
    } as unknown as globalThis.Response);
    await expect(putioService.listFolders(99)).rejects.toThrow('File not found');
  });
});

describe('putioService.createFolder', () => {
  it('reads the new folder from the top-level body', async () => {
    answer({ status: 'OK', file: { id: 4242, name: 'Drovie', file_type: 'FOLDER' } });
    const folder = await putioService.createFolder('Drovie', 0);
    expect(folder.id).toBe(4242);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ name: 'Drovie', parent_id: 0 });
  });
});
