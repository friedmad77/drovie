// Jackett row on the Status page (PLX-359). put.io finds releases through
// Jackett, so a put.io install with Jackett missing or broken finds nothing.

const settingsService = { getDownloadProvider: jest.fn(), getJackettConfig: jest.fn() };
jest.mock('../settingsService', () => ({ __esModule: true, default: settingsService }));
jest.mock('../nasStorageService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../plex/services/plexService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../external-services/services/processorStatusService', () => ({ processorStatusService: {} }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({ __esModule: true, default: {} }));
const detectBundledJackett = jest.fn();
jest.mock('../../../setup/services/bundledJackettService', () => ({ detectBundledJackett }));

import { checkJackett } from '../healthCheckService';

const config = (overrides: Record<string, unknown> = {}) => ({
  url: 'http://jackett:9117/', apiKey: 'key', enabled: true, ...overrides,
});
const answer = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as globalThis.Response;

describe('checkJackett', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    jest.resetAllMocks();
    global.fetch = fetchMock as unknown as typeof fetch;
    settingsService.getDownloadProvider.mockResolvedValue('putio');
    settingsService.getJackettConfig.mockResolvedValue(config());
    detectBundledJackett.mockResolvedValue({ found: false });
  });

  it('is off when nothing downloads with put.io', async () => {
    settingsService.getDownloadProvider.mockResolvedValue('radarr');
    expect((await checkJackett()).state).toBe('off');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is a problem when put.io is used and Jackett has no address or key', async () => {
    settingsService.getJackettConfig.mockResolvedValue(config({ apiKey: null }));
    expect(await checkJackett()).toEqual({ state: 'problem', message: expect.stringContaining('isn\'t set up') });
  });

  it('says so when the bundled Jackett is running but not connected', async () => {
    settingsService.getJackettConfig.mockResolvedValue(config({ url: null, apiKey: null }));
    detectBundledJackett.mockResolvedValue({ found: true });
    expect((await checkJackett()).message).toContain('running but Drovie isn\'t connected');
  });

  it('is a problem when torrent search is off', async () => {
    settingsService.getJackettConfig.mockResolvedValue(config({ enabled: false }));
    expect((await checkJackett()).message).toContain('turned off');
  });

  it('counts configured indexers when Jackett answers', async () => {
    fetchMock.mockResolvedValue(answer(200, [{ id: 'a', configured: true }, { id: 'b', configured: true }]));
    expect(await checkJackett()).toEqual({ state: 'ok', message: 'Connected, 2 indexers.' });
    expect(fetchMock.mock.calls[0][0]).toBe('http://jackett:9117/api/v2.0/indexers?configured=true&apikey=key');
  });

  it('is a problem with no indexers', async () => {
    fetchMock.mockResolvedValue(answer(200, []));
    expect((await checkJackett()).message).toContain('no indexers');
  });

  it('is a problem when the key is rejected', async () => {
    fetchMock.mockResolvedValue(answer(401, null));
    expect((await checkJackett()).message).toContain('rejected the API key');
  });

  it('is a problem when Jackett can\'t be reached', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    expect((await checkJackett()).message).toContain('can\'t reach Jackett at http://jackett:9117');
  });
});
