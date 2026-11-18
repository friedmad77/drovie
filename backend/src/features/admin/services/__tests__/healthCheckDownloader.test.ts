// Drovie Downloader row on the Status page (PLX-377). The poller's cached
// reading can be up to 30s old, so a check must ask the downloader itself.

const settingsService = { getDownloadProvider: jest.fn(), getSetting: jest.fn() };
jest.mock('../settingsService', () => ({ __esModule: true, default: settingsService }));
jest.mock('../nasStorageService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../plex/services/plexService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
const processorStatusService = { refreshNow: jest.fn(), getSnapshot: jest.fn() };
jest.mock('../../../external-services/services/processorStatusService', () => ({ processorStatusService }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../setup/services/bundledJackettService', () => ({ detectBundledJackett: jest.fn() }));

import { checkDownloader } from '../healthCheckService';

const unreachable = { reachable: false, unreachableReason: 'connection_refused', status: { state: 'idle' }, snapshotAgeMs: 60_000 };
const reachable = { reachable: true, unreachableReason: null, status: { state: 'idle' }, snapshotAgeMs: 0 };

describe('checkDownloader', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    settingsService.getDownloadProvider.mockResolvedValue('putio');
    settingsService.getSetting.mockImplementation(async (key: string) =>
      key === 'processor_status_url' ? { value: 'http://host.docker.internal:9494' } : null);
  });

  it('re-tests live, so a stale "not answering" reading clears as soon as the downloader is back', async () => {
    let snapshot: unknown = unreachable;
    processorStatusService.getSnapshot.mockImplementation(() => snapshot);
    processorStatusService.refreshNow.mockImplementation(async () => { snapshot = reachable; });

    expect(await checkDownloader()).toEqual({ state: 'ok', message: 'Running (idle).' });
    expect(processorStatusService.refreshNow).toHaveBeenCalledTimes(1);
  });

  it('is a problem when the live test also fails', async () => {
    processorStatusService.getSnapshot.mockReturnValue(unreachable);
    processorStatusService.refreshNow.mockResolvedValue(undefined);

    expect((await checkDownloader()).state).toBe('problem');
    expect(processorStatusService.refreshNow).toHaveBeenCalledTimes(1);
  });

  it('does not call the downloader when nothing downloads with put.io', async () => {
    settingsService.getDownloadProvider.mockResolvedValue('radarr');
    expect((await checkDownloader()).state).toBe('off');
    expect(processorStatusService.refreshNow).not.toHaveBeenCalled();
  });

  it('does not call the downloader when its status is turned off', async () => {
    settingsService.getSetting.mockImplementation(async (key: string) =>
      key === 'processor_status_enabled' ? { value: 'false' } : null);
    expect((await checkDownloader()).state).toBe('off');
    expect(processorStatusService.refreshNow).not.toHaveBeenCalled();
  });
});
