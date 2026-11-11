import {
  isClientDisconnectError,
  describeClientDisconnect,
  logStreamError
} from '../clientDisconnect';

/**
 * Node's own abort error: when a client tears down an in-flight request,
 * `_http_server.js` destroys the IncomingMessage with
 * `connResetException('aborted')` — message 'aborted', code 'ECONNRESET'.
 */
function nodeAbortedError(): Error {
  const error = new Error('aborted') as Error & { code?: string };
  error.code = 'ECONNRESET';
  return error;
}

function errorWithCode(code: string, message = 'boom'): Error {
  const error = new Error(message) as Error & { code?: string };
  error.code = code;
  return error;
}

describe('isClientDisconnectError', () => {
  it('classifies Node\'s aborted request error as a disconnect', () => {
    expect(isClientDisconnectError(nodeAbortedError())).toBe(true);
  });

  it.each(['ECONNRESET', 'ECONNABORTED', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_DESTROYED'])(
    'classifies %s as a disconnect',
    (code) => {
      expect(isClientDisconnectError(errorWithCode(code))).toBe(true);
    }
  );

  it('classifies a bare "socket hang up" error as a disconnect', () => {
    expect(isClientDisconnectError(new Error('socket hang up'))).toBe(true);
  });

  it('does not classify an unexpected error as a disconnect', () => {
    expect(isClientDisconnectError(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('does not classify an unrelated socket error code as a disconnect', () => {
    expect(isClientDisconnectError(errorWithCode('ETIMEDOUT'))).toBe(false);
  });

  it('handles non-error values without throwing', () => {
    expect(isClientDisconnectError(undefined)).toBe(false);
    expect(isClientDisconnectError(null)).toBe(false);
    expect(isClientDisconnectError('aborted')).toBe(false);
  });
});

describe('describeClientDisconnect', () => {
  it('renders a one-line summary with message and code', () => {
    expect(describeClientDisconnect(nodeAbortedError())).toBe('aborted (ECONNRESET)');
  });

  it('omits the code when the error has none', () => {
    expect(describeClientDisconnect(new Error('socket hang up'))).toBe('socket hang up');
  });
});

describe('logStreamError', () => {
  const makeLogger = () => ({ debug: jest.fn(), error: jest.fn() });

  it('does not log a client disconnect at error level', () => {
    const logger = makeLogger();

    logStreamError(logger, 'SSE connection for user alice', nodeAbortedError());

    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledTimes(1);
    expect(logger.debug.mock.calls[0][0]).toContain('aborted (ECONNRESET)');
    expect(logger.debug.mock.calls[0][0]).toContain('SSE connection for user alice');
  });

  it('logs an unexpected error at error level with the error attached', () => {
    const logger = makeLogger();
    const unexpected = new Error('Cannot read properties of undefined');

    logStreamError(logger, 'SSE connection for user alice', unexpected);

    expect(logger.debug).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith('SSE connection for user alice:', unexpected);
  });
});
