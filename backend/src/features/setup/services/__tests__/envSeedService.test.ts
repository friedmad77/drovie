jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() },
}));

import { pool } from '../../../../shared/database/db';
import { seedSettingsFromEnv } from '../envSeedService';

const query = pool.query as jest.Mock;

describe('seedSettingsFromEnv', () => {
  beforeEach(() => query.mockReset());

  it('does nothing when no mapped env var is set', async () => {
    expect(await seedSettingsFromEnv({})).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('ignores placeholder values such as configured_in_database', async () => {
    expect(await seedSettingsFromEnv({ TMDB_API_KEY: 'configured_in_database' })).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('fills only empty rows, and only before setup is complete', async () => {
    query.mockResolvedValue({ rows: [{ key: 'tmdb_api_key' }] });

    const filled = await seedSettingsFromEnv({ TMDB_API_KEY: 'abc123', APP_URL: 'https://drovie.example' });

    expect(filled).toEqual(['tmdb_api_key']);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/COALESCE\(TRIM\(s\.value\), ''\) = ''/);
    expect(sql).toMatch(/NOT EXISTS[\s\S]*value = 'true'/);
    expect(params[0]).toEqual(['tmdb_api_key', 'email_app_url']);
    expect(params[1]).toEqual(['abc123', 'https://drovie.example']);
    expect(params[2]).toBe('setup_completed');
  });

  it('turns torrent search on when it fills a Jackett setting', async () => {
    query.mockResolvedValueOnce({ rows: [{ key: 'jackett_url' }, { key: 'jackett_api_key' }] })
      .mockResolvedValueOnce({ rows: [] });

    await seedSettingsFromEnv({ JACKETT_URL: 'http://jackett:9117', JACKETT_API_KEY: 'k' });

    expect(query).toHaveBeenCalledTimes(2);
    const [sql] = query.mock.calls[1];
    expect(sql).toMatch(/key = 'enable_torrent_search'/);
    expect(sql).toMatch(/= 2/);
  });

  it('leaves torrent search alone when no Jackett setting was filled', async () => {
    query.mockResolvedValue({ rows: [{ key: 'tmdb_api_key' }] });
    await seedSettingsFromEnv({ TMDB_API_KEY: 'abc123', JACKETT_URL: 'http://jackett:9117' });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('never throws: a failed seed falls back to the runtime env lookup', async () => {
    query.mockRejectedValue(new Error('db down'));
    await expect(seedSettingsFromEnv({ TMDB_API_KEY: 'abc123' })).resolves.toEqual([]);
  });
});
