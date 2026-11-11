/**
 * Shared API error handler for external service errors
 * Extracted from movies.ts and tv-shows.ts (identical patterns)
 * Uses the more complete movies.ts version (includes AbortError + ECONNREFUSED handling)
 */

import { Response } from 'express';

interface ServiceLogger {
  error(...args: unknown[]): void;
}

/**
 * Handle external API errors consistently across routes
 * Logs the error and returns an appropriate HTTP response
 */
export function handleExternalAPIError(error: unknown, res: Response, serviceName: string, logger: ServiceLogger) {
  // Log only essential error information
  if (error && typeof error === 'object' && 'response' in error) {
    const axiosError = error as { response?: { status?: number; statusText?: string; data?: { status_message?: string } } };
    logger.error(`❌ ${serviceName} API Error: ${axiosError.response?.status} ${axiosError.response?.statusText || ''} - ${axiosError.response?.data?.status_message || 'Unknown error'}`);
  } else if (error instanceof Error) {
    logger.error(`❌ ${serviceName} Error: ${error.message}`);
  } else {
    logger.error(`❌ ${serviceName} Unknown Error: ${String(error)}`);
  }

  // Handle axios errors with specific status codes
  if (error && typeof error === 'object' && 'response' in error) {
    const axiosError = error as { response?: { status?: number; headers?: Record<string, string> } };
    if (axiosError.response?.status === 429) {
      // Emit a real Retry-After *header*, not just a body field. PlexDrop's
      // APIClient reads the header and only accepts 0...30, so a body-only
      // hint left it falling back to a ~0.4s retry — burning its whole retry
      // budget inside the same rate-limit window and amplifying the storm.
      const upstream = Number(axiosError.response?.headers?.['retry-after']);
      const retryAfter = Number.isFinite(upstream) && upstream > 0
        ? Math.min(upstream, 30)
        : 5;
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: `${serviceName} rate limit exceeded`,
        details: 'Please wait a moment before trying again',
        retryAfter
      });
    }
    if (axiosError.response?.status === 401) {
      return res.status(503).json({
        error: `${serviceName} authentication failed`,
        details: `Invalid or expired ${serviceName} API key`
      });
    }
    if (axiosError.response?.status && axiosError.response.status >= 500) {
      return res.status(503).json({
        error: `${serviceName} temporarily unavailable`,
        details: `The ${serviceName.toLowerCase()} service is experiencing issues`
      });
    }
  }

  // Handle network/timeout errors
  if (error instanceof Error) {
    if (error.name === 'AbortError') {
      return res.status(408).json({
        error: 'Request timeout',
        details: `${serviceName} service did not respond in time`
      });
    }
    if (error.message.includes('ECONNREFUSED') || error.message.includes('fetch failed')) {
      return res.status(503).json({
        error: `${serviceName} service unavailable`,
        details: `Cannot connect to ${serviceName.toLowerCase()} service`
      });
    }
  }

  return res.status(500).json({
    error: `Failed to communicate with ${serviceName}`,
    details: 'An unexpected error occurred'
  });
}
