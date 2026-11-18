const readdir = jest.fn();
jest.mock('fs', () => ({ promises: { readdir: (...args: unknown[]) => readdir(...args) } }));
jest.mock('../settingsService', () => ({ __esModule: true, default: { getSetting: jest.fn() } }));
jest.mock('../nasStorageService', () => ({ __esModule: true, default: { isEnabled: jest.fn() } }));
jest.mock('../../../plex/services/plexService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../../shared/tmdb/tmdbClient', () => ({ tmdbGet: jest.fn() }));
jest.mock('../../../external-services/services/processorStatusService', () => ({ processorStatusService: {} }));
jest.mock('../../../external-services/services/pushNotificationService', () => ({ __esModule: true, default: {} }));

import settingsService from '../settingsService';
import nasStorageService from '../nasStorageService';
import { checkMediaShare } from '../healthCheckService';

const getSetting = settingsService.getSetting as jest.Mock;
const isEnabled = nasStorageService.isEnabled as jest.Mock;

describe('checkMediaShare (PLX-387)', () => {
  beforeEach(() => {
    jest.useRealTimers();
    readdir.mockReset();
    isEnabled.mockResolvedValue(true);
    getSetting.mockImplementation(async (key: string) => (key === 'nas_movies_path' ? { value: '/media/Movies' } : null));
  });

  it('reports readable folders as fine', async () => {
    readdir.mockResolvedValue(['A (2001)']);
    await expect(checkMediaShare({ retryDelayMs: 0 })).resolves.toEqual({ state: 'ok', message: 'Library folders are readable.' });
  });

  it('asks once more before calling an erroring folder down', async () => {
    readdir.mockRejectedValueOnce(new Error('EHOSTDOWN')).mockResolvedValueOnce(['A (2001)']);
    await expect(checkMediaShare({ retryDelayMs: 0 })).resolves.toMatchObject({ state: 'ok' });
    expect(readdir).toHaveBeenCalledTimes(2);
  });

  it('reports a folder that errors twice', async () => {
    readdir.mockRejectedValue(new Error('EIO'));
    await expect(checkMediaShare({ retryDelayMs: 0 })).resolves.toEqual({
      state: 'problem',
      message: '/media/Movies can\'t be read. The media share may not be mounted.',
    });
  });

  it('treats an empty folder as an unmounted share', async () => {
    readdir.mockResolvedValue([]);
    await expect(checkMediaShare({ retryDelayMs: 0 })).resolves.toMatchObject({ state: 'problem', message: expect.stringContaining('is empty') });
  });

  it('waits on a stuck read instead of starting another one', async () => {
    jest.useFakeTimers();
    let answer: (entries: string[]) => void = () => undefined;
    readdir.mockReturnValue(new Promise<string[]>(resolve => { answer = resolve; }));

    const firstCheck = checkMediaShare({ retryDelayMs: 0 });
    await jest.advanceTimersByTimeAsync(20000);
    await expect(firstCheck).resolves.toEqual({
      state: 'problem',
      message: '/media/Movies isn\'t answering. The media share may not be mounted.',
    });

    const secondCheck = checkMediaShare({ retryDelayMs: 0 });
    await jest.advanceTimersByTimeAsync(1000);
    answer(['A (2001)']);
    await expect(secondCheck).resolves.toMatchObject({ state: 'ok' });
    expect(readdir).toHaveBeenCalledTimes(1);
  });
});
