import { Request, Response, NextFunction } from 'express';
import settingsService from '../../admin/services/settingsService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('WebhookRateLimiter');

interface RateLimitData {
  count: number;
  resetTime: number;
}

/**
 * Simple in-memory rate limiter for webhook endpoints
 * In production, consider using Redis for distributed rate limiting
 */
class WebhookRateLimiter {
  private requests: Map<string, RateLimitData> = new Map();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    // Clean up expired entries every minute
    this.cleanupInterval = setInterval(() => this.cleanup(), 60000);
  }

  /**
   * Middleware to rate limit webhook requests
   */
  async middleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Get rate limit from settings
      const limitSetting = await settingsService.getSetting('webhook_rate_limit');
      const limit = parseInt(limitSetting?.value || '10');

      // Get client IP
      const ip = this.getClientIp(req);

      // Get or create rate limit data for this IP
      const now = Date.now();
      const windowMs = 60000; // 1 minute window
      let data = this.requests.get(ip);

      if (!data || data.resetTime < now) {
        // New window
        data = { count: 1, resetTime: now + windowMs };
        this.requests.set(ip, data);
      } else {
        // Existing window
        data.count++;
      }

      // Set rate limit headers
      res.setHeader('X-RateLimit-Limit', limit);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, limit - data.count));
      res.setHeader('X-RateLimit-Reset', new Date(data.resetTime).toISOString());

      // Check if limit exceeded
      if (data.count > limit) {
        res.setHeader('Retry-After', Math.ceil((data.resetTime - now) / 1000));
        res.status(429).json({
          error: 'Too many requests',
          message: `Rate limit exceeded. Maximum ${limit} requests per minute.`,
          retryAfter: Math.ceil((data.resetTime - now) / 1000)
        });
        return;
      }

      next();
    } catch (error) {
      logger.error('Rate limiter error:', error);
      // Don't block request if rate limiter fails
      next();
    }
  }

  /**
   * Get client IP address from request
   */
  private getClientIp(req: Request): string {
    // Check various headers for real IP (when behind proxy)
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) {
      const ips = typeof forwarded === 'string' ? forwarded : forwarded[0];
      return ips.split(',')[0].trim();
    }

    const real = req.headers['x-real-ip'];
    if (real) {
      return typeof real === 'string' ? real : real[0];
    }

    // Fallback to socket address
    return req.socket.remoteAddress || 'unknown';
  }

  /**
   * Clean up expired rate limit entries
   */
  private cleanup(): void {
    const now = Date.now();
    for (const [ip, data] of this.requests.entries()) {
      if (data.resetTime < now) {
        this.requests.delete(ip);
      }
    }
  }

  /**
   * Clear all rate limit data (useful for testing)
   */
  reset(): void {
    this.requests.clear();
  }

  /**
   * Cleanup on shutdown
   */
  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.requests.clear();
  }
}

// Export singleton instance
export const webhookRateLimiter = new WebhookRateLimiter();