/**
 * Regression test for the SSE disconnect-noise bug.
 *
 * `req.on('error')` fires with Node's `Error: aborted` every time a client closes
 * a tab, reloads, or navigates away. Logging that at ERROR forwards it to Sentry
 * (see `utils/logger.ts` -> `logToSentry`), so every routine disconnect became an
 * exception with a stack trace — unbounded noise on a long-lived connection type,
 * burying the genuine SSE failures you actually need during an incident.
 */
import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';

const mockLogger = {
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  status: jest.fn(),
  success: jest.fn(),
  batch: jest.fn(),
  serviceDebug: jest.fn()
};

jest.mock('../../../../utils/logger', () => {
  const actual = jest.requireActual('../../../../utils/logger');
  return {
    ...actual,
    createServiceLogger: () => mockLogger
  };
});

jest.mock('jsonwebtoken', () => ({
  verify: jest.fn()
}));

import jwt from 'jsonwebtoken';
import { pool } from '../../../../shared/database/db';
import sseRouter from '../sse';
import { sseManager } from '../../../../shared/services/sseManager';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Poll until `predicate` holds or the budget runs out — avoids fixed-sleep flakiness. */
async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await wait(10);
  }
}

describe('GET /api/sse/events disconnect handling', () => {
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    // jest.config sets `resetMocks: true`, which wipes implementations declared in
    // module factories before every test — both of these must be (re)armed here.
    (jwt.verify as jest.Mock).mockReturnValue({ userId: 1 });
    (pool.query as jest.Mock).mockResolvedValue({
      rows: [{ id: 1, username: 'alice', is_admin: false }]
    });

    const app = express();
    app.use('/api/sse', sseRouter);
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    sseManager.disconnectAll();
    await new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  });

  /** Open an SSE connection and resolve once the server has sent its first event. */
  function openSseConnection(): Promise<http.ClientRequest> {
    return new Promise((resolve, reject) => {
      const req = http.get(
        `http://127.0.0.1:${port}/api/sse/events?token=fake-jwt`,
        (res) => {
          res.once('data', () => resolve(req));
        }
      );
      req.on('error', () => {
        /* the abort below surfaces here on the client side; not the subject of this test */
      });
      req.setTimeout(5000, () => reject(new Error('SSE connection never established')));
    });
  }

  it('does not log an aborted client connection at error level', async () => {
    const req = await openSseConnection();
    await waitFor(() => sseManager.getStats().totalClients === 1);
    mockLogger.error.mockClear();
    mockLogger.debug.mockClear();

    // A tab close / reload / navigation: the client tears down mid-stream.
    req.destroy();

    await waitFor(() => sseManager.getStats().totalClients === 0);
    await wait(50); // let any trailing handlers run

    expect(mockLogger.error).not.toHaveBeenCalled();

    const debugMessages = mockLogger.debug.mock.calls.map((call) => String(call[0]));
    expect(debugMessages.some((message) => message.includes('client disconnected'))).toBe(true);
  });

  it('cleans the client up exactly once despite close and error both firing', async () => {
    const req = await openSseConnection();
    await waitFor(() => sseManager.getStats().totalClients === 1);
    mockLogger.info.mockClear();

    req.destroy();

    await waitFor(() => sseManager.getStats().totalClients === 0);
    await wait(50);

    const disconnectLogs = mockLogger.info.mock.calls
      .map((call) => String(call[0]))
      .filter((message) => message.includes('SSE client disconnected'));
    expect(disconnectLogs).toHaveLength(1);
    expect(sseManager.getStats().totalClients).toBe(0);
  });
});
