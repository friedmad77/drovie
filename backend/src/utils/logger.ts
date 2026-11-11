/**
 * Centralized logging utility for the Plex Request backend
 * Provides structured logging with configurable levels and environment-based control
 * Integrates with Sentry for error monitoring (WARN and ERROR levels)
 */

import { logToSentry, addBreadcrumb } from './sentryLogger';
import { SENSITIVE_PARAMS } from '../shared/utils/secureLogging';

/**
 * ANSI color codes for structured log output
 */
const COLORS_ENABLED = process.stdout.isTTY && !process.env.NO_COLOR;

const ANSI = {
  reset: COLORS_ENABLED ? '\x1b[0m' : '',
  dim: COLORS_ENABLED ? '\x1b[90m' : '',
  red: COLORS_ENABLED ? '\x1b[31m' : '',
  yellow: COLORS_ENABLED ? '\x1b[33m' : '',
  cyan: COLORS_ENABLED ? '\x1b[36m' : '',
};

const LEVEL_COLORS: Record<string, string> = {
  ERROR: ANSI.red,
  WARN: ANSI.yellow,
  DEBUG: ANSI.dim,
};

/**
 * Strip decorative emojis from log messages, keeping status indicators (✅ ❌ ⚠️)
 */
function stripEmojis(message: string): string {
  // Remove all emoji characters except ✅ (U+2705), ❌ (U+274C), ⚠ (U+26A0)
  return message
    .replace(/(?![\u2705\u274C\u26A0])(?:[\u{1F000}-\u{1FFFF}]|[\u{2600}-\u{27BF}]|[\u{FE00}-\u{FE0F}]|\u{200D}|\u{20E3}|[\u{E0020}-\u{E007F}])/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Redact sensitive parameters from a URL string
 */
function redactUrlParams(url: string): string {
  if (!url) return url;
  try {
    // Handle both full URLs and paths with query strings
    const hasProtocol = url.startsWith('http');
    const urlObj = hasProtocol ? new URL(url) : new URL(url, 'http://placeholder');

    SENSITIVE_PARAMS.forEach(param => {
      if (urlObj.searchParams.has(param)) {
        urlObj.searchParams.set(param, '[REDACTED]');
      }
    });

    return hasProtocol ? urlObj.toString() : urlObj.pathname + urlObj.search;
  } catch {
    // If URL parsing fails, try regex-based redaction
    return SENSITIVE_PARAMS.reduce((str, param) => {
      const regex = new RegExp(`([?&]${param}=)[^&]+`, 'gi');
      return str.replace(regex, `$1[REDACTED]`);
    }, url);
  }
}

/**
 * Sanitize an error object for safe logging (removes API keys from axios errors)
 */
function sanitizeErrorForLogging(error: unknown): unknown {
  if (!error || typeof error !== 'object') {
    return error;
  }

  // Check if this is an axios error (has config property with url/params)
  const axiosError = error as {
    name?: string;
    message?: string;
    code?: string;
    config?: {
      url?: string;
      method?: string;
      params?: Record<string, unknown>;
      timeout?: number;
    };
    response?: {
      status?: number;
      statusText?: string;
    };
    stack?: string;
  };

  if (axiosError.config) {
    // This is likely an axios error - create a sanitized version
    const sanitized: Record<string, unknown> = {
      name: axiosError.name || 'AxiosError',
      message: axiosError.message,
      code: axiosError.code,
    };

    // Sanitize config (remove sensitive params, redact URL)
    if (axiosError.config) {
      sanitized.config = {
        method: axiosError.config.method,
        url: axiosError.config.url ? redactUrlParams(axiosError.config.url) : undefined,
        timeout: axiosError.config.timeout,
        // Don't include params - they might contain API keys
      };
    }

    // Include response status if available
    if (axiosError.response) {
      sanitized.response = {
        status: axiosError.response.status,
        statusText: axiosError.response.statusText,
      };
    }

    // Include stack trace but not the full object
    if (axiosError.stack) {
      // Take just the first few lines of stack trace
      sanitized.stack = axiosError.stack.split('\n').slice(0, 5).join('\n');
    }

    return sanitized;
  }

  // For regular errors, just return a safe representation
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack?.split('\n').slice(0, 5).join('\n'),
    };
  }

  return error;
}

export enum LogLevel {
  ERROR = 0,
  WARN = 1,
  INFO = 2,
  DEBUG = 3
}

export class Logger {
  private logLevel: LogLevel;
  private service: string;

  constructor(service: string = 'App') {
    this.service = service;
    this.logLevel = this.getLogLevel();
  }

  private getLogLevel(): LogLevel {
    const envLevel = process.env.LOG_LEVEL?.toUpperCase();

    switch (envLevel) {
      case 'ERROR':
        return LogLevel.ERROR;
      case 'WARN':
        return LogLevel.WARN;
      case 'INFO':
        return LogLevel.INFO;
      case 'DEBUG':
        return LogLevel.DEBUG;
      default:
        // Default: Production = INFO, Development = DEBUG
        return process.env.NODE_ENV === 'production' ? LogLevel.INFO : LogLevel.DEBUG;
    }
  }

  private formatMessage(level: string, message: string): string {
    const timestamp = new Date().toISOString();
    const cleaned = stripEmojis(message);
    const levelColor = LEVEL_COLORS[level] || '';
    const r = ANSI.reset;
    return `${ANSI.dim}[${timestamp}]${r} ${levelColor}[${level}]${r} ${ANSI.cyan}[${this.service}]${r} ${cleaned}`;
  }

  error(message: string, ...args: unknown[]): void {
    if (this.logLevel >= LogLevel.ERROR) {
      // Sanitize args to remove API keys from axios errors
      const sanitizedArgs = args.map(arg => sanitizeErrorForLogging(arg));
      console.error(this.formatMessage('ERROR', message), ...sanitizedArgs);

      // Send to Sentry - extract error object if present in args.
      // The extra payload is built from `sanitizedArgs`, never from `args` —
      // see the note in warn() for why a raw arg must never reach Sentry.
      const errorArg = args.find(arg => arg instanceof Error) as Error | undefined;
      const extraData: Record<string, unknown> = {};
      args.forEach((arg, index) => {
        // Errors are reported via captureException below, not duplicated in extra
        if (arg instanceof Error) return;
        const safe = sanitizedArgs[index];
        if (typeof arg === 'object' && arg !== null) {
          Object.assign(extraData, safe as Record<string, unknown>);
        } else {
          extraData[`arg_${index}`] = safe;
        }
      });

      logToSentry('error', message, {
        service: this.service,
        extra: Object.keys(extraData).length > 0 ? extraData : undefined
      }, errorArg);
    }
  }

  warn(message: string, ...args: unknown[]): void {
    if (this.logLevel >= LogLevel.WARN) {
      // Sanitize args to remove API keys from axios errors
      const sanitizedArgs = args.map(arg => sanitizeErrorForLogging(arg));
      console.warn(this.formatMessage('WARN', message), ...sanitizedArgs);

      // Send to Sentry - extract extra data from args.
      //
      // ⚠️ Build this from `sanitizedArgs`, NEVER from the raw `args`. An
      // AxiosError is `instanceof Error`, so it falls through to the
      // `arg_${index}` branch and used to land in the Sentry payload
      // untouched. `maskSensitiveData` (in sentryLogger) masks by KEY NAME and
      // cannot reach a credential embedded inside a string value — notably
      // `error.request._header`, which holds the full outgoing request line and
      // headers ("GET /3/person/popular?api_key=… HTTP/1.1 … X-Plex-Token: …").
      // Sanitizing only the console copy is what shipped API keys to Sentry in
      // cleartext. Regression test: __tests__/loggerSentryLeak.test.ts
      const extraData: Record<string, unknown> = {};
      args.forEach((arg, index) => {
        const safe = sanitizedArgs[index];
        if (typeof arg === 'object' && arg !== null && !(arg instanceof Error)) {
          Object.assign(extraData, safe as Record<string, unknown>);
        } else if (arg !== undefined) {
          extraData[`arg_${index}`] = safe;
        }
      });

      logToSentry('warning', message, {
        service: this.service,
        extra: Object.keys(extraData).length > 0 ? extraData : undefined
      });
    }
  }

  info(message: string, ...args: unknown[]): void {
    if (this.logLevel >= LogLevel.INFO) {
      console.log(this.formatMessage('INFO', message), ...args);

      // Add breadcrumb for Sentry context (no message sent to Sentry)
      const data: Record<string, unknown> = {};
      args.forEach((arg, index) => {
        if (typeof arg === 'object' && arg !== null) {
          Object.assign(data, arg);
        } else if (arg !== undefined) {
          data[`arg_${index}`] = arg;
        }
      });

      addBreadcrumb(this.service, message, Object.keys(data).length > 0 ? data : undefined, 'info');
    }
  }

  debug(message: string, ...args: unknown[]): void {
    if (this.logLevel >= LogLevel.DEBUG) {
      // Sanitize args to remove API keys from axios errors
      const sanitizedArgs = args.map(arg => sanitizeErrorForLogging(arg));
      console.log(this.formatMessage('DEBUG', message), ...sanitizedArgs);
    }
  }

  /**
   * Add a breadcrumb to Sentry for tracing context
   * Useful for adding context that will appear in error reports
   */
  breadcrumb(message: string, data?: Record<string, unknown>): void {
    addBreadcrumb(this.service, message, data);
  }

  /**
   * Batch operation logging - for operations that process multiple items
   */
  batch(operation: string, count: number, details?: string): void {
    const message = details
      ? `${operation}: processed ${count} items - ${details}`
      : `${operation}: processed ${count} items`;
    this.info(message);
  }

  /**
   * Service status logging - for service lifecycle events
   */
  status(message: string): void {
    this.info(message);
  }

  /**
   * Success logging - for completed operations
   */
  success(message: string): void {
    this.info(`✅ ${message}`);
  }

  /**
   * Service-specific debug logging (controlled by environment variables)
   */
  serviceDebug(serviceName: string, message: string, ...args: unknown[]): void {
    const debugVar = `DEBUG_${serviceName.toUpperCase()}`;
    if (process.env[debugVar] === 'true') {
      this.debug(`[${serviceName}] ${message}`, ...args);
    }
  }
}

/**
 * Default logger instance
 */
export const logger = new Logger();

/**
 * Create a service-specific logger
 */
export function createServiceLogger(serviceName: string): Logger {
  return new Logger(serviceName);
}

/**
 * Legacy console.log replacement for gradual migration
 * Use sparingly - prefer structured logging methods above
 */
export function log(message: string, ...args: unknown[]): void {
  logger.info(message, ...args);
}

/**
 * Performance timing utility
 */
export class Timer {
  private startTime: number;
  private logger: Logger;

  constructor(logger: Logger, operation: string) {
    this.startTime = Date.now();
    this.logger = logger;
    this.logger.debug(`Starting: ${operation}`);
  }

  end(operation: string): void {
    const duration = Date.now() - this.startTime;
    this.logger.debug(`Completed: ${operation} (${duration}ms)`);
  }
}