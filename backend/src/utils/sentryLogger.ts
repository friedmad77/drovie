/**
 * Sentry logging utilities for structured error reporting
 * Integrates with the existing Logger class to send errors/warnings to Sentry
 */

import * as Sentry from '@sentry/node';
import { maskSensitiveData } from '../shared/utils/secureLogging';

// Cached Sentry configuration to avoid database calls on every log
let cachedConfig: SentryConfig | null = null;
let configLastFetched = 0;
const CONFIG_CACHE_TTL = 60000; // 1 minute

export interface SentryConfig {
  enabled: boolean;
  logLevel: 'warning' | 'error';
}

/**
 * Set the Sentry configuration (called from settings service or during init)
 */
export function setSentryConfig(config: SentryConfig): void {
  cachedConfig = config;
  configLastFetched = Date.now();
}

/**
 * Get cached Sentry config, with fallback to enabled state from Sentry itself
 */
export function getSentryConfig(): SentryConfig {
  // If we have a recent cached config, use it
  if (cachedConfig && Date.now() - configLastFetched < CONFIG_CACHE_TTL) {
    return cachedConfig;
  }

  // Fallback: check if Sentry is initialized and enabled
  const client = Sentry.getClient();
  return {
    enabled: !!client,
    logLevel: 'warning'
  };
}

/**
 * Check if a log level should be sent to Sentry based on config
 */
function shouldLogToSentry(level: 'error' | 'warning' | 'info' | 'debug'): boolean {
  const config = getSentryConfig();

  if (!config.enabled) {
    return false;
  }

  // Error always gets sent
  if (level === 'error') {
    return true;
  }

  // Warning gets sent if log level is 'warning'
  if (level === 'warning' && config.logLevel === 'warning') {
    return true;
  }

  return false;
}

export interface LogToSentryOptions {
  service: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
  fingerprint?: string[];
}

/**
 * Send a log message to Sentry
 * @param level - Sentry severity level
 * @param message - Log message
 * @param options - Additional context (service name, tags, extra data)
 * @param error - Optional error object for error-level logs
 */
export function logToSentry(
  level: 'error' | 'warning',
  message: string,
  options: LogToSentryOptions,
  error?: Error
): void {
  if (!shouldLogToSentry(level)) {
    return;
  }

  try {
    Sentry.withScope((scope) => {
      // Set the service name as a tag
      scope.setTag('service', options.service);

      // Add any additional tags
      if (options.tags) {
        Object.entries(options.tags).forEach(([key, value]) => {
          scope.setTag(key, value);
        });
      }

      // Add extra context (masked for sensitive data)
      if (options.extra) {
        const maskedExtra = maskSensitiveData(options.extra) as Record<string, unknown>;
        Object.entries(maskedExtra).forEach(([key, value]) => {
          scope.setExtra(key, value);
        });
      }

      // Set fingerprint for grouping if provided
      if (options.fingerprint) {
        scope.setFingerprint(options.fingerprint);
      }

      // Set the level
      scope.setLevel(level);

      // If we have an error object, capture it
      if (error) {
        Sentry.captureException(error);
      } else {
        // Otherwise just capture the message
        Sentry.captureMessage(message, level);
      }
    });
  } catch (sentryError) {
    // Silently fail - don't let Sentry errors break the application
    console.error('[Sentry] Failed to send log:', sentryError);
  }
}

/**
 * Add a breadcrumb to Sentry for tracing
 * Breadcrumbs provide context for when errors occur
 */
export function addBreadcrumb(
  category: string,
  message: string,
  data?: Record<string, unknown>,
  level: Sentry.SeverityLevel = 'info'
): void {
  const config = getSentryConfig();

  if (!config.enabled) {
    return;
  }

  try {
    // Mask any sensitive data in breadcrumb data
    const maskedData = data ? maskSensitiveData(data) as Record<string, unknown> : undefined;

    Sentry.addBreadcrumb({
      category,
      message,
      data: maskedData,
      level,
      timestamp: Date.now() / 1000
    });
  } catch (error) {
    // Silently fail
    console.error('[Sentry] Failed to add breadcrumb:', error);
  }
}

/**
 * Capture an exception directly to Sentry with context
 */
export function captureException(
  error: Error,
  context?: {
    service?: string;
    tags?: Record<string, string>;
    extra?: Record<string, unknown>;
  }
): void {
  const config = getSentryConfig();

  if (!config.enabled) {
    return;
  }

  try {
    Sentry.withScope((scope) => {
      if (context?.service) {
        scope.setTag('service', context.service);
      }

      if (context?.tags) {
        Object.entries(context.tags).forEach(([key, value]) => {
          scope.setTag(key, value);
        });
      }

      if (context?.extra) {
        const maskedExtra = maskSensitiveData(context.extra) as Record<string, unknown>;
        Object.entries(maskedExtra).forEach(([key, value]) => {
          scope.setExtra(key, value);
        });
      }

      Sentry.captureException(error);
    });
  } catch (sentryError) {
    console.error('[Sentry] Failed to capture exception:', sentryError);
  }
}

/**
 * Set user context for Sentry (useful for tracking which user encountered an error)
 */
export function setUser(user: { id?: string; username?: string; email?: string } | null): void {
  const config = getSentryConfig();

  if (!config.enabled) {
    return;
  }

  try {
    Sentry.setUser(user);
  } catch (error) {
    console.error('[Sentry] Failed to set user:', error);
  }
}

/**
 * Clear user context from Sentry
 */
export function clearUser(): void {
  setUser(null);
}

/**
 * Interface for batched error reporting
 */
export interface BatchedError {
  message: string;
  error?: Error;
  context?: Record<string, unknown>;
}

/**
 * Send a batch of errors as a single aggregated Sentry event
 * This prevents N+1 API call issues when processing multiple items
 * @param errors - Array of errors to batch together
 * @param options - Additional context for the batch
 */
export function logBatchedErrors(
  errors: BatchedError[],
  options: {
    service: string;
    operation: string;
    tags?: Record<string, string>;
    extra?: Record<string, unknown>;
  }
): void {
  if (!shouldLogToSentry('error') || errors.length === 0) {
    return;
  }

  try {
    Sentry.withScope((scope) => {
      // Set the service name as a tag
      scope.setTag('service', options.service);
      scope.setTag('operation', options.operation);
      scope.setTag('error_count', errors.length.toString());
      scope.setTag('batched', 'true');

      // Add any additional tags
      if (options.tags) {
        Object.entries(options.tags).forEach(([key, value]) => {
          scope.setTag(key, value);
        });
      }

      // Group errors by error message/type for better organization
      const errorGroups: Record<string, { count: number; examples: BatchedError[] }> = {};
      errors.forEach((err) => {
        const errorKey = err.error?.message || err.message || 'Unknown error';
        if (!errorGroups[errorKey]) {
          errorGroups[errorKey] = { count: 0, examples: [] };
        }
        errorGroups[errorKey].count++;
        // Keep up to 3 examples per error type
        if (errorGroups[errorKey].examples.length < 3) {
          errorGroups[errorKey].examples.push(err);
        }
      });

      // Build aggregated error message
      const errorTypes = Object.keys(errorGroups);
      const totalErrors = errors.length;
      const message = `${totalErrors} error(s) occurred during ${options.operation}: ${errorTypes.length} unique error type(s)`;

      // Add extra context with error summary
      const maskedExtra = maskSensitiveData({
        ...options.extra,
        error_summary: {
          total_errors: totalErrors,
          unique_error_types: errorTypes.length,
          error_groups: Object.entries(errorGroups).map(([errorType, group]) => ({
            error_type: errorType,
            count: group.count,
            examples: group.examples.map((e) => ({
              message: e.message,
              context: e.context
            }))
          }))
        },
        // Include first error as the primary exception if available
        first_error: errors[0]?.error?.message || errors[0]?.message
      }) as Record<string, unknown>;

      Object.entries(maskedExtra).forEach(([key, value]) => {
        scope.setExtra(key, value);
      });

      // Set fingerprint to group similar batch errors together
      scope.setFingerprint([options.operation, errorTypes.sort().join(',')]);

      scope.setLevel('error');

      // Use the first error as the primary exception, or create a generic one
      const primaryError = errors[0]?.error || new Error(message);
      Sentry.captureException(primaryError);
    });
  } catch (sentryError) {
    // Silently fail - don't let Sentry errors break the application
    console.error('[Sentry] Failed to send batched errors:', sentryError);
  }
}
