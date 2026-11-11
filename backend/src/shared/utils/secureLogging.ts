/**
 * Secure logging utilities to prevent sensitive data exposure
 */

const SENSITIVE_FIELDS = [
  'password',
  'token', 
  'plex_token',
  'api_key',
  'secret',
  'key',
  'auth',
  'oauth',
  'jwt',
  'refresh_token'
];

/**
 * Keys whose VALUES are raw HTTP transport data, dropped wholesale rather than
 * walked.
 *
 * `maskSensitiveData` masks by KEY NAME, so a credential embedded *inside* a
 * string value is invisible to it. The one that matters is `request._header` on an
 * axios error: a plain string holding the entire outgoing request line and
 * headers — `GET /3/person/popular?api_key=… HTTP/1.1\r\n… X-Plex-Token: …`.
 * Nothing above would have masked it, and this function is the last thing
 * between a logged error and Sentry. Headers are listed for the same reason
 * (`config.headers` / `response.headers` carry Authorization, X-Plex-Token,
 * Cookie). Regression test: `utils/__tests__/loggerSentryLeak.test.ts`.
 */
const TRANSPORT_FIELDS = [
  '_header',
  '_headers',
  'headers',
  'rawheaders',
  'cookie',
  'cookies',
  'socket',
  'agent',
  'connection'
];

/**
 * Does this value look like a Node HTTP request/response object? Those carry
 * `_header` somewhere in their graph (directly, or via `agent.sockets[…]
 * ._httpMessage`), so they are redacted whole rather than walked.
 */
function isHttpTransportObject(value: object): boolean {
  return '_header' in value || 'socket' in value || 'httpVersion' in value;
}

/**
 * Query-string parameters that carry credentials. Shared with `utils/logger.ts`
 * so the two redaction paths cannot drift apart.
 */
export const SENSITIVE_PARAMS = ['api_key', 'apikey', 'token', 'key', 'secret', 'password', 'auth'];

const SENSITIVE_PARAM_PATTERN = new RegExp(
  `\\b(${SENSITIVE_PARAMS.join('|')})=([^&\\s"']+)`,
  'gi'
);

/**
 * Redact `…&api_key=abc…` style credentials embedded in a string.
 *
 * Key-name masking can only see values it can name. A credential sitting in the
 * middle of a URL, a request line, or a free-text error message is just part of
 * a string, so it needs a pass of its own. Deliberately regex-based rather than
 * URL-parsing: this runs over arbitrary strings, not just well-formed URLs.
 */
export function redactSensitiveQueryParams(value: string): string {
  return value.replace(SENSITIVE_PARAM_PATTERN, '$1=[REDACTED]');
}

/**
 * Masks sensitive fields in an object for safe logging
 */
export function maskSensitiveData(obj: unknown, depth = 0): unknown {
  if (depth > 3) return '[Deep Object]'; // Prevent infinite recursion
  
  if (obj === null || obj === undefined) {
    return obj;
  }
  
  if (typeof obj === 'string') {
    return redactSensitiveQueryParams(obj);
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => maskSensitiveData(item, depth + 1));
  }
  
  const masked: Record<string, unknown> = {};
  
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const keyLower = key.toLowerCase();
    const isSensitive = SENSITIVE_FIELDS.some(field => keyLower.includes(field));
    
    if (isSensitive) {
      // Mask the value but show if it exists
      masked[key] = value ? '[MASKED]' : null;
    } else if (TRANSPORT_FIELDS.includes(keyLower)) {
      masked[key] = value ? '[REDACTED]' : null;
    } else if (value !== null && typeof value === 'object' && isHttpTransportObject(value)) {
      masked[key] = '[REDACTED]';
    } else if (typeof value === 'object') {
      masked[key] = maskSensitiveData(value, depth + 1);
    } else if (typeof value === 'string') {
      masked[key] = redactSensitiveQueryParams(value);
    } else {
      masked[key] = value;
    }
  }
  
  return masked;
}

/**
 * Safe console.log that automatically masks sensitive data
 */
export function secureLog(message: string, data?: unknown): void {
  if (data) {
    console.log(message, maskSensitiveData(data));
  } else {
    console.log(message);
  }
}

/**
 * Safe console.error that automatically masks sensitive data
 */
export function secureLogError(message: string, error?: unknown): void {
  if (error) {
    // For Error objects, preserve the message and stack but mask other properties
    if (error instanceof Error) {
      const maskedError = maskSensitiveData(error) as Record<string, unknown>;
      console.error(message, {
        name: error.name,
        message: error.message,
        stack: error.stack,
        ...maskedError
      });
    } else {
      console.error(message, maskSensitiveData(error));
    }
  } else {
    console.error(message);
  }
}

/**
 * Patterns that indicate an error message might contain sensitive data
 * (API keys, tokens, URLs with credentials, etc.)
 */
const SENSITIVE_ERROR_PATTERNS = [
  /api[_-]?key/i,
  /token/i,
  /secret/i,
  /password/i,
  /credential/i,
  /authorization/i,
  /bearer/i,
  /https?:\/\/[^/]*:[^@]*@/i, // URLs with embedded credentials
  /[a-f0-9]{32,}/i, // Long hex strings (potential keys/tokens)
];

/**
 * Sanitize an error for safe inclusion in client responses.
 *
 * IMPORTANT: Always log the full error server-side before calling this.
 * This function returns a generic message to prevent API key/token leakage.
 *
 * @param error - The caught error
 * @param fallbackMessage - Generic message to return (required)
 * @returns Safe error message for client response
 *
 * @example
 * ```typescript
 * } catch (error) {
 *   logger.error('Plex connection failed:', error);
 *   res.status(500).json({
 *     error: sanitizeErrorForClient(error, 'Failed to connect to Plex')
 *   });
 * }
 * ```
 */
export function sanitizeErrorForClient(error: unknown, fallbackMessage: string): string {
  // Always default to the generic fallback message for safety
  if (!error) {
    return fallbackMessage;
  }

  // Get the error message if it exists
  const errorMessage = error instanceof Error ? error.message : String(error);

  // Check if the error message might contain sensitive data
  const mightContainSensitiveData = SENSITIVE_ERROR_PATTERNS.some(pattern =>
    pattern.test(errorMessage)
  );

  if (mightContainSensitiveData) {
    // Return generic message - never expose potentially sensitive error details
    return fallbackMessage;
  }

  // For known safe error types, we can include a bit more context
  // but still be conservative
  if (error instanceof Error) {
    // Network errors are generally safe to expose
    if (error.message.includes('ECONNREFUSED')) {
      return `${fallbackMessage}: Service unavailable`;
    }
    if (error.message.includes('ETIMEDOUT') || error.message.includes('timeout')) {
      return `${fallbackMessage}: Request timed out`;
    }
    if (error.message.includes('ENOTFOUND')) {
      return `${fallbackMessage}: Host not found`;
    }
  }

  // Default to generic message for all other cases
  return fallbackMessage;
}