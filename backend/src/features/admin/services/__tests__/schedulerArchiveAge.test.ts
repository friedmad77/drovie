/// <reference types="jest" />

/**
 * Auto-archiving measured a request's age from `requested_at` — when the user
 * *asked* for it — rather than from `available_at`, when it actually landed on
 * Plex. For a movie those are usually minutes apart, so the bug stayed hidden.
 *
 * For a TV season it is pathological. Lioness S3 was requested once, up front,
 * on 2026-08-03: one row per episode, all sharing that `requested_at`. Every
 * episode that aired afterwards was already older than the 24h threshold the
 * instant it flipped to available, so the very next scheduler tick archived it —
 * E02 after 11 minutes, E03 after 17, E04 after 47. Episodes vanished from the
 * UI while the user was still being told they had just arrived.
 *
 * `available_at` is best-effort (not every path that sets status='available'
 * stamps it), so the predicate coalesces to `requested_at` for legacy rows
 * rather than making them un-archivable.
 */

jest.mock('../settingsService', () => ({
  __esModule: true,
  default: { getSetting: jest.fn() },
}));

jest.mock('../../../../utils/logger', () => ({
  createServiceLogger: () => ({
    error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn(),
    status: jest.fn(), success: jest.fn(), batch: jest.fn(),
  }),
}));

import { buildArchiveAgePredicate } from '../schedulerService';

describe('buildArchiveAgePredicate', () => {
  it('measures age from when the request became available', () => {
    expect(buildArchiveAgePredicate(24)).toMatch(/available_at/);
  });

  it('does not measure age from when the request was made', () => {
    // `requested_at` may appear only inside a COALESCE fallback, never as the
    // left-hand side of the age comparison.
    expect(buildArchiveAgePredicate(24)).not.toMatch(/^\s*requested_at\s*</);
  });

  it('falls back to requested_at for legacy rows that were never stamped', () => {
    expect(buildArchiveAgePredicate(24)).toMatch(/COALESCE\(available_at,\s*requested_at\)/i);
  });

  it('embeds the configured threshold', () => {
    expect(buildArchiveAgePredicate(72)).toContain("INTERVAL '72 hours'");
  });
});
