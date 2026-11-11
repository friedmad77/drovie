/**
 * Classification of "the client went away" stream/socket errors.
 *
 * Long-lived responses (SSE above all) end exactly one way in production: the
 * client disappears. A tab close, a reload, a navigation, a phone locking, a
 * proxy recycling the connection — every one of them surfaces as an error event
 * on the request or a failed write on the response. None of them is a fault.
 *
 * This matters because `logger.error` forwards to Sentry
 * (`utils/logger.ts` -> `logToSentry`), so blanket-logging these turns routine
 * disconnects into an unbounded stream of Sentry exceptions with stack traces —
 * which is precisely what buries a *genuine* SSE failure when you go looking for
 * one during an incident.
 *
 * Use `logStreamError` on any long-lived-response error path so expected
 * teardown lands at DEBUG and anything unexpected still lands at ERROR.
 */

/**
 * Error codes that mean the peer is gone, not that we did something wrong.
 *
 * Note `ECONNRESET` is what Node itself attaches to the `Error: aborted` it
 * destroys an IncomingMessage with when a client aborts mid-request
 * (`connResetException('aborted')` in `_http_server.js`).
 */
const DISCONNECT_CODES = new Set([
  'ECONNRESET',                  // peer reset the connection / request aborted
  'ECONNABORTED',                // connection aborted before completion
  'EPIPE',                       // wrote to a socket the peer already closed
  'ERR_STREAM_PREMATURE_CLOSE',  // stream torn down before it finished
  'ERR_STREAM_DESTROYED',        // wrote to an already-destroyed stream
  'ERR_STREAM_WRITE_AFTER_END'   // wrote after the response was ended
]);

/**
 * Messages carried by disconnect errors that arrive without a useful code.
 * Kept to exact matches — substring matching would swallow real failures whose
 * message merely mentions one of these words.
 */
const DISCONNECT_MESSAGES = new Set([
  'aborted',
  'request aborted',
  'socket hang up'
]);

interface ErrorLike {
  code?: unknown;
  message?: unknown;
}

/**
 * True when `error` represents an ordinary client disconnect rather than a fault.
 */
export function isClientDisconnectError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const { code, message } = error as ErrorLike;

  if (typeof code === 'string' && DISCONNECT_CODES.has(code)) {
    return true;
  }

  if (typeof message === 'string' && DISCONNECT_MESSAGES.has(message.toLowerCase())) {
    return true;
  }

  return false;
}

/**
 * One-line summary of a disconnect, for a DEBUG log that carries no stack trace.
 */
export function describeClientDisconnect(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return String(error);
  }

  const { code, message } = error as ErrorLike;
  const text = typeof message === 'string' && message ? message : 'unknown error';

  return typeof code === 'string' && code ? `${text} (${code})` : text;
}

/**
 * Minimal logger surface this module needs — keeps it decoupled from the
 * concrete `Logger` class (and trivially mockable in tests).
 */
export interface StreamErrorLogger {
  debug(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

/**
 * Log an error from a long-lived response at the severity it deserves.
 *
 * Client disconnects go to DEBUG as a single line with no error object attached
 * (no stack, no Sentry event). Anything else keeps the original ERROR behaviour,
 * error object included, so genuine failures stay loud.
 *
 * @param context Human-readable description of the connection, without trailing
 *                punctuation — e.g. `SSE connection for user alice (ID: 1)`.
 */
export function logStreamError(
  logger: StreamErrorLogger,
  context: string,
  error: unknown
): void {
  if (isClientDisconnectError(error)) {
    logger.debug(`${context}: client disconnected — ${describeClientDisconnect(error)}`);
    return;
  }

  logger.error(`${context}:`, error);
}
