/// <reference types="jest" />

/**
 * `getTmdbApiKey`/`getOmdbApiKey` resolve as `setting || process.env.X || null`,
 * so the env var is a fallback for when the database setting is missing.
 *
 * In production that fallback is a **placeholder, not a key**: CI writes
 * `TMDB_API_KEY=configured_in_database` into the deployed env file, because
 * `deployment/scripts/deploy-*.sh` refuse to deploy unless a non-empty
 * `TMDB_API_KEY=` line exists. The real key lives in the settings table.
 *
 * Left as-is, clearing the settings row makes every TMDB call fall back to the
 * literal string `configured_in_database` and come back 401 — which reads as a
 * TMDB outage rather than a configuration problem. That is exactly how a
 * backfill run against production failed on all 29 rows.
 *
 * Returning null instead surfaces the real, actionable error the callers
 * already handle ("TMDB API key not configured").
 */

jest.mock('../../database/db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import { pool } from '../../database/db';
import configHelper from '../configHelper';

const mockPool = pool as unknown as { query: jest.Mock };

/** No settings row, so resolution falls through to the environment. */
const noSettingRow = () => mockPool.query.mockResolvedValue({ rows: [] });

describe('configHelper — placeholder API keys resolve to null', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    // configHelper memoises settings; start each case from a clean cache.
    configHelper.clearCache?.();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("rejects CI's `configured_in_database` TMDB placeholder", async () => {
    noSettingRow();
    process.env.TMDB_API_KEY = 'configured_in_database';

    await expect(configHelper.getTmdbApiKey()).resolves.toBeNull();
  });

  it('rejects the setup-env.sh TMDB placeholder', async () => {
    noSettingRow();
    process.env.TMDB_API_KEY = 'your_tmdb_api_key_here';

    await expect(configHelper.getTmdbApiKey()).resolves.toBeNull();
  });

  it('rejects the OMDb placeholder', async () => {
    noSettingRow();
    process.env.OMDB_API_KEY = 'your_omdb_api_key_here';

    await expect(configHelper.getOmdbApiKey()).resolves.toBeNull();
  });

  it('still returns a genuine env key when no setting exists', async () => {
    noSettingRow();
    process.env.TMDB_API_KEY = '0123456789abcdef0123456789abcdef';

    await expect(configHelper.getTmdbApiKey()).resolves.toBe('0123456789abcdef0123456789abcdef');
  });

  it('prefers the settings row over the env placeholder', async () => {
    mockPool.query.mockResolvedValue({ rows: [{ value: 'fedcba9876543210fedcba9876543210' }] });
    process.env.TMDB_API_KEY = 'configured_in_database';

    await expect(configHelper.getTmdbApiKey()).resolves.toBe('fedcba9876543210fedcba9876543210');
  });
});
