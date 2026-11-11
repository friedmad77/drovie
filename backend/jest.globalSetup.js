/**
 * Jest global setup: resolve a reachable Postgres for the `*.db.test.ts` suites.
 *
 * Those suites run real SQL against a real server (mocked-pool tests can't catch
 * a parse error like `UNION types integer and text cannot be matched`). The
 * server they should use differs by environment, and the two candidates are not
 * distinguishable by configuration alone:
 *
 *   - CI sets DATABASE_URL=postgresql://test_user:test_password@localhost:5432/test_db
 *     and provisions a postgres:15 service for it.
 *   - `src/shared/test/setup.ts` sets that *same* string as a placeholder when
 *     DATABASE_URL is unset, so its presence proves nothing locally.
 *   - Local dev runs docker-compose.local, which provisions role `plex_user` /
 *     database `plex_requests` and has no `test_user` role at all.
 *
 * So we probe each candidate in order and keep the first that answers. The
 * winner is published to the test workers as TEST_PG_CONFIG (JSON). When none
 * answer we publish nothing: locally the DB suites skip themselves with a
 * pointer to the compose command, while in CI a missing database is a hard
 * failure — a silently skipped regression test is worse than a red one.
 */

const { Pool } = require('pg');

const CONNECT_TIMEOUT_MS = 2_000;

const isCI = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';

const buildCandidates = () => {
  const candidates = [];

  // 1. Explicit DB_* vars win — an operator pointing the suite somewhere on
  //    purpose should not be second-guessed.
  if (process.env.DB_HOST || process.env.DB_USER || process.env.DB_NAME) {
    candidates.push({
      label: 'DB_* environment variables',
      config: {
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT || '5432', 10),
        database: process.env.DB_NAME || 'plex_requests',
        user: process.env.DB_USER || 'plex_user',
        password: process.env.DB_PASSWORD || 'plex_password',
      },
    });
  }

  // 2. DATABASE_URL — real in CI, a placeholder locally. The probe sorts it out.
  if (process.env.DATABASE_URL) {
    candidates.push({
      label: 'DATABASE_URL',
      config: { connectionString: process.env.DATABASE_URL },
    });
  }

  // 3. The docker-compose.local stack, i.e. the documented local-dev setup.
  candidates.push({
    label: 'docker-compose.local (plex_user@localhost:5432/plex_requests)',
    config: {
      host: 'localhost',
      port: 5432,
      database: 'plex_requests',
      user: 'plex_user',
      password: 'plex_password',
    },
  });

  return candidates;
};

const probe = async (config) => {
  const pool = new Pool({ ...config, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  try {
    await pool.query('SELECT 1');
    return null;
  } catch (err) {
    return err;
  } finally {
    await pool.end().catch(() => undefined);
  }
};

// A refused connection surfaces as an AggregateError with an empty `message`
// (Node tries IPv6 and IPv4), so reach into `errors` before giving up on text.
const describeError = (err) => {
  if (err.message) return err.message;
  if (Array.isArray(err.errors) && err.errors.length) {
    return err.errors.map((e) => e.message || e.code).join('; ');
  }
  return err.code || String(err);
};

module.exports = async () => {
  const failures = [];

  for (const candidate of buildCandidates()) {
    const err = await probe(candidate.config);
    if (!err) {
      process.env.TEST_PG_CONFIG = JSON.stringify(candidate.config);
      process.env.TEST_PG_LABEL = candidate.label;
      return;
    }
    failures.push(`  - ${candidate.label}: ${describeError(err)}`);
  }

  delete process.env.TEST_PG_CONFIG;
  delete process.env.TEST_PG_LABEL;

  const detail = failures.join('\n');

  if (isCI) {
    throw new Error(
      'No reachable Postgres for the *.db.test.ts suites. CI must not skip them.\n' +
        `Tried:\n${detail}`
    );
  }

  // Written straight to stderr: src/shared/test/setup.ts replaces global.console
  // with jest.fn()s, so console output from tests goes nowhere.
  process.stderr.write(
    '\n⚠️  No reachable Postgres — *.db.test.ts suites will be SKIPPED.\n' +
      '   Start the local stack to run them:\n' +
      '   docker-compose -f deployment/docker/docker-compose.local.yml up -d\n' +
      `   Tried:\n${detail}\n\n`
  );
};
