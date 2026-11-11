jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../../../shared/database/db';
import {
  DEFAULT_SERVER_NAME,
  getServerName,
  getServerNameSync,
  invalidateServerName,
  normalizeServerName,
  __resetServerNameForTests,
} from '../serverNameService';

const query = pool.query as jest.Mock;

describe('serverNameService', () => {
  beforeEach(() => {
    query.mockReset();
    __resetServerNameForTests();
  });

  it('normalizes blank and whitespace-only values to the default', () => {
    expect(normalizeServerName('')).toBe(DEFAULT_SERVER_NAME);
    expect(normalizeServerName('   ')).toBe(DEFAULT_SERVER_NAME);
    expect(normalizeServerName(null)).toBe(DEFAULT_SERVER_NAME);
    expect(normalizeServerName("  Dana's Plex ")).toBe("Dana's Plex");
  });

  it('reads the server_name setting and caches it', async () => {
    query.mockResolvedValue({ rows: [{ value: "Dana's Plex" }] });

    expect(await getServerName()).toBe("Dana's Plex");
    expect(await getServerName()).toBe("Dana's Plex");
    expect(query).toHaveBeenCalledTimes(1);
    expect(getServerNameSync()).toBe("Dana's Plex");
  });

  it('falls back to the default when the row is missing', async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await getServerName()).toBe(DEFAULT_SERVER_NAME);
  });

  it('keeps the last known name when the read fails', async () => {
    query.mockResolvedValueOnce({ rows: [{ value: 'First' }] });
    expect(await getServerName()).toBe('First');

    invalidateServerName();
    query.mockRejectedValueOnce(new Error('db down'));
    expect(await getServerName()).toBe('First');
  });

  it('re-reads after invalidation so a saved value shows up immediately', async () => {
    query.mockResolvedValueOnce({ rows: [{ value: 'Old' }] });
    expect(await getServerName()).toBe('Old');

    query.mockResolvedValueOnce({ rows: [{ value: 'New' }] });
    invalidateServerName();
    expect(await getServerName()).toBe('New');
  });

  it('returns the default synchronously before anything has loaded', () => {
    query.mockResolvedValue({ rows: [{ value: 'Later' }] });
    expect(getServerNameSync()).toBe(DEFAULT_SERVER_NAME);
  });
});
