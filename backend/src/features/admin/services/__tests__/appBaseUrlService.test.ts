jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../../../shared/database/db';
import {
  getAppBaseUrl,
  getAppBaseUrlSync,
  invalidateAppBaseUrl,
  resolveAppBaseUrl,
  __resetAppBaseUrlForTests,
} from '../appBaseUrlService';

const query = pool.query as jest.Mock;
const ORIGINAL_APP_URL = process.env.APP_URL;

describe('appBaseUrlService', () => {
  beforeEach(() => {
    query.mockReset();
    __resetAppBaseUrlForTests();
    process.env.APP_URL = 'https://env.example';
  });

  afterAll(() => {
    if (ORIGINAL_APP_URL === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = ORIGINAL_APP_URL;
  });

  it('prefers the saved setting over APP_URL', () => {
    expect(resolveAppBaseUrl('https://saved.example/')).toBe('https://saved.example');
  });

  it('falls back to APP_URL only when the setting is blank', () => {
    expect(resolveAppBaseUrl('  ')).toBe('https://env.example');
    expect(resolveAppBaseUrl(null)).toBe('https://env.example');
  });

  it('reads the setting once and serves the sync read from the cache', async () => {
    query.mockResolvedValue({ rows: [{ value: 'https://saved.example' }] });

    expect(await getAppBaseUrl()).toBe('https://saved.example');
    expect(getAppBaseUrlSync()).toBe('https://saved.example');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('re-reads after a save invalidates the cache', async () => {
    query.mockResolvedValueOnce({ rows: [{ value: 'https://old.example' }] });
    await getAppBaseUrl();

    query.mockResolvedValueOnce({ rows: [{ value: 'https://new.example' }] });
    invalidateAppBaseUrl();
    expect(await getAppBaseUrl()).toBe('https://new.example');
  });

  it('keeps the last known value when the settings read fails', async () => {
    query.mockResolvedValueOnce({ rows: [{ value: 'https://saved.example' }] });
    await getAppBaseUrl();

    query.mockRejectedValueOnce(new Error('db down'));
    invalidateAppBaseUrl();
    expect(await getAppBaseUrl()).toBe('https://saved.example');
  });
});
