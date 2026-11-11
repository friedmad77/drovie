/**
 * Regression test: `logger.warn` / `logger.error` must not ship credentials to Sentry.
 *
 * `Logger.warn`/`Logger.error` build TWO copies of their args: the console copy is
 * routed through `sanitizeErrorForLogging`, the Sentry copy was built from the RAW
 * args. The guard `typeof arg === 'object' && !(arg instanceof Error)` is FALSE for
 * an AxiosError (it extends Error), so the whole error landed in
 * `extra['arg_N']` untouched.
 *
 * `maskSensitiveData` — the only thing between that and Sentry — masks by KEY NAME,
 * and cannot reach a credential embedded in `error.request._header`: a plain string
 * holding the full HTTP request line, e.g.
 *   `GET /3/person/popular?api_key=... HTTP/1.1\r\nX-Plex-Token: ...`
 *
 * ⚠️ Asserting on `console.warn` PASSES against the vulnerable code — that copy is
 * already sanitized. The assertion has to be on what reaches `logToSentry`.
 */
import http from 'http';
import type { AddressInfo } from 'net';
import axios from 'axios';

const mockLogToSentry = jest.fn();

jest.mock('../sentryLogger', () => ({
  logToSentry: (...args: unknown[]) => mockLogToSentry(...args),
  addBreadcrumb: jest.fn(),
}));

import { createServiceLogger } from '../logger';
import { maskSensitiveData } from '../../shared/utils/secureLogging';

const TMDB_KEY = 'deadbeefdeadbeefdeadbeefdeadbeef';
const PLEX_TOKEN = 'zzTopSecretPlexToken99';

/**
 * A real AxiosError from a real socket — `request._header` only exists on an
 * actual `http.ClientRequest`, so a hand-rolled fake would not reproduce this.
 */
async function realAxiosError(): Promise<unknown> {
  const server = http.createServer((_req, res) => {
    res.writeHead(401);
    res.end('unauthorized');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  try {
    // The key appears three ways on purpose: in the URL string, in `params`,
    // and (with the Plex token) inside the serialized `request._header`.
    await axios.get(`http://127.0.0.1:${port}/3/person/popular?api_key=${TMDB_KEY}`, {
      params: { api_key: TMDB_KEY, page: 1 },
      headers: { 'X-Plex-Token': PLEX_TOKEN },
    });
    throw new Error('expected the request to fail');
  } catch (error) {
    return error;
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** JSON.stringify that survives the circular refs on a ClientRequest. */
function serialize(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, val) => {
    if (typeof val === 'object' && val !== null) {
      if (seen.has(val)) return '[Circular]';
      seen.add(val);
    }
    if (typeof val === 'bigint') return val.toString();
    return val;
  }) ?? '';
}

describe('Logger -> Sentry credential leak', () => {
  let axiosError: unknown;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;

  beforeAll(async () => {
    axiosError = await realAxiosError();
  });

  beforeEach(() => {
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('captured a real axios error whose _header carries both credentials', () => {
    // Guard: if this ever stops holding, the tests below would pass vacuously.
    const raw = serialize(axiosError);
    expect(raw).toContain(TMDB_KEY);
    expect(raw).toContain(PLEX_TOKEN);
  });

  it('does not leak credentials into the Sentry payload from logger.warn', () => {
    const logger = createServiceLogger('LeakTest');
    logger.warn('Watch-status fetch failed for rating key 1234:', axiosError);

    expect(mockLogToSentry).toHaveBeenCalledTimes(1);
    const [, , options] = mockLogToSentry.mock.calls[0];
    const payload = serialize(options);

    expect(payload).not.toContain(TMDB_KEY);
    expect(payload).not.toContain(PLEX_TOKEN);
  });

  /**
   * `error()` routes an `instanceof Error` arg to `logToSentry`'s 4th parameter
   * (-> `Sentry.captureException`) instead of into `extra`, so it never leaked
   * the way `warn()` did. That 4th argument is still the RAW error, deliberately
   * — Sentry needs the real object for the stack trace and grouping, and with
   * this repo's `Sentry.init` (no `extraErrorDataIntegration`, no `beforeSend`)
   * it serializes name/message/stack only. Enabling either would put the axios
   * `config`/`request` back on the wire; this test does not cover that.
   */
  it('does not leak credentials into the Sentry payload from logger.error', () => {
    const logger = createServiceLogger('LeakTest');
    logger.error('TMDB request failed:', axiosError);

    expect(mockLogToSentry).toHaveBeenCalledTimes(1);
    const [, , options] = mockLogToSentry.mock.calls[0];
    const payload = serialize(options);

    expect(payload).not.toContain(TMDB_KEY);
    expect(payload).not.toContain(PLEX_TOKEN);
  });

  it('keeps the diagnostics that make the log useful', () => {
    const logger = createServiceLogger('LeakTest');
    logger.warn('Watch-status fetch failed:', axiosError);

    const [, , options] = mockLogToSentry.mock.calls[0];
    const payload = serialize(options);

    expect(payload).toContain('401');
    expect(payload).toContain('/3/person/popular');
    // URL-encoded by redactUrlParams' URLSearchParams round-trip
    expect(payload).toMatch(/api_key=(\[REDACTED\]|%5BREDACTED%5D)/);
  });

  it('maskSensitiveData redacts HTTP transport internals on its own', () => {
    // Second layer: catches raw errors nested inside a wrapper object, which
    // sanitizeErrorForLogging does not descend into.
    const masked = serialize(maskSensitiveData({ context: { error: axiosError } }));

    expect(masked).not.toContain(TMDB_KEY);
    expect(masked).not.toContain(PLEX_TOKEN);
  });
});
