/**
 * Frontend logging utility with Sentry integration
 * Mirrors the backend logger pattern for consistency
 */

import * as Sentry from '@sentry/react';

export enum LogLevel {
  ERROR = 0,
  WARN = 1,
  INFO = 2,
  DEBUG = 3
}

// Cached configuration
let logLevel: LogLevel = import.meta.env.PROD ? LogLevel.INFO : LogLevel.DEBUG;
let sentryEnabled: boolean = import.meta.env.PROD;
let sentryLogLevel: 'warning' | 'error' = 'warning';

/**
 * Configure the logger settings (called after Sentry settings are fetched)
 */
export function configureLogger(config: {
  logLevel?: LogLevel;
  sentryEnabled?: boolean;
  sentryLogLevel?: 'warning' | 'error';
}): void {
  if (config.logLevel !== undefined) logLevel = config.logLevel;
  if (config.sentryEnabled !== undefined) sentryEnabled = config.sentryEnabled;
  if (config.sentryLogLevel !== undefined) sentryLogLevel = config.sentryLogLevel;
}

/**
 * Mask sensitive data before logging
 */
function maskSensitiveData(obj: unknown, depth = 0): unknown {
  if (depth > 3) return '[Deep Object]';

  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => maskSensitiveData(item, depth + 1));
  }

  const sensitiveFields = ['password', 'token', 'api_key', 'secret', 'key', 'auth', 'jwt'];
  const masked: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    const keyLower = key.toLowerCase();
    const isSensitive = sensitiveFields.some(field => keyLower.includes(field));

    if (isSensitive) {
      masked[key] = value ? '[MASKED]' : null;
    } else if (typeof value === 'object') {
      masked[key] = maskSensitiveData(value, depth + 1);
    } else {
      masked[key] = value;
    }
  }

  return masked;
}

/**
 * Check if a log level should be sent to Sentry
 */
function shouldLogToSentry(level: 'error' | 'warning'): boolean {
  if (!sentryEnabled) return false;
  if (level === 'error') return true;
  if (level === 'warning' && sentryLogLevel === 'warning') return true;
  return false;
}

/**
 * Extract extra data from args for Sentry
 */
function extractExtraData(args: unknown[], maskData = true): Record<string, unknown> {
  const extraData: Record<string, unknown> = {};
  args.forEach((arg, index) => {
    if (typeof arg === 'object' && arg !== null && !(arg instanceof Error)) {
      const processed = maskData ? maskSensitiveData(arg) : arg;
      Object.assign(extraData, processed as Record<string, unknown>);
    } else if (arg !== undefined) {
      extraData[`arg_${index}`] = arg;
    }
  });
  return extraData;
}

/**
 * Logger class for frontend logging with Sentry integration
 */
export class Logger {
  private service: string;

  constructor(service: string = 'App') {
    this.service = service;
  }

  private formatMessage(level: string, message: string): string {
    const timestamp = new Date().toISOString();
    return `[${timestamp}] [${level}] [${this.service}] ${message}`;
  }

  error(message: string, ...args: unknown[]): void {
    if (logLevel >= LogLevel.ERROR) {
      console.error(this.formatMessage('ERROR', message), ...args);

      // Send to Sentry
      if (shouldLogToSentry('error')) {
        try {
          const errorArg = args.find(arg => arg instanceof Error) as Error | undefined;
          const extraData = extractExtraData(args.filter(arg => !(arg instanceof Error)));

          Sentry.withScope((scope) => {
            scope.setTag('service', this.service);
            scope.setLevel('error');

            if (Object.keys(extraData).length > 0) {
              Object.entries(extraData).forEach(([key, value]) => {
                scope.setExtra(key, value);
              });
            }

            if (errorArg) {
              Sentry.captureException(errorArg);
            } else {
              Sentry.captureMessage(message, 'error');
            }
          });
        } catch (e) {
          // Silently fail - don't let Sentry errors break the app
          console.error('[Logger] Failed to send to Sentry:', e);
        }
      }
    }
  }

  warn(message: string, ...args: unknown[]): void {
    if (logLevel >= LogLevel.WARN) {
      console.warn(this.formatMessage('WARN', message), ...args);

      // Send to Sentry
      if (shouldLogToSentry('warning')) {
        try {
          const extraData = extractExtraData(args);

          Sentry.withScope((scope) => {
            scope.setTag('service', this.service);
            scope.setLevel('warning');

            if (Object.keys(extraData).length > 0) {
              Object.entries(extraData).forEach(([key, value]) => {
                scope.setExtra(key, value);
              });
            }

            Sentry.captureMessage(message, 'warning');
          });
        } catch (e) {
          console.error('[Logger] Failed to send to Sentry:', e);
        }
      }
    }
  }

  info(message: string, ...args: unknown[]): void {
    if (logLevel >= LogLevel.INFO) {
      console.log(this.formatMessage('INFO', message), ...args);

      // Add breadcrumb for Sentry context
      if (sentryEnabled) {
        try {
          const data = extractExtraData(args);

          Sentry.addBreadcrumb({
            category: this.service,
            message,
            data: Object.keys(data).length > 0 ? data : undefined,
            level: 'info',
            timestamp: Date.now() / 1000
          });
        } catch {
          // Silently fail - Sentry not initialized
        }
      }
    }
  }

  debug(message: string, ...args: unknown[]): void {
    if (logLevel >= LogLevel.DEBUG) {
      console.log(this.formatMessage('DEBUG', message), ...args);

      // Add breadcrumb for Sentry context
      if (sentryEnabled) {
        try {
          Sentry.addBreadcrumb({
            category: this.service,
            message,
            level: 'debug',
            timestamp: Date.now() / 1000
          });
        } catch {
          // Silently fail - Sentry not initialized
        }
      }
    }
  }

  /**
   * Add a breadcrumb to Sentry for tracing context
   */
  breadcrumb(message: string, data?: Record<string, unknown>): void {
    if (sentryEnabled) {
      try {
        Sentry.addBreadcrumb({
          category: this.service,
          message,
          data: data ? maskSensitiveData(data) as Record<string, unknown> : undefined,
          level: 'info',
          timestamp: Date.now() / 1000
        });
      } catch {
        // Silently fail - Sentry not initialized
      }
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
export function createLogger(service: string): Logger {
  return new Logger(service);
}
