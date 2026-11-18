import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { pool } from '../../../shared/database/db';
import settingsService from '../../admin/services/settingsService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('WebhookAuth');

const LOGGED_WEBHOOK_HEADERS = ['user-agent', 'content-type', 'content-length'] as const;

/**
 * Webhook authentication and validation utilities
 */
export class WebhookAuth {
  /**
   * Generate a new secure API key
   */
  static generateApiKey(): string {
    // Generate 32 bytes of random data and encode as base64url
    return crypto.randomBytes(32).toString('base64url');
  }

  /**
   * Hash an API key for storage
   */
  static async hashApiKey(apiKey: string): Promise<string> {
    const salt = await bcrypt.genSalt(10);
    return bcrypt.hash(apiKey, salt);
  }

  /**
   * Verify an API key against stored hash
   */
  static async verifyApiKey(apiKey: string, hash: string): Promise<boolean> {
    if (!apiKey || !hash) return false;
    return bcrypt.compare(apiKey, hash);
  }

  /**
   * Check if webhook is enabled in settings
   */
  static async isWebhookEnabled(): Promise<boolean> {
    const setting = await settingsService.getSetting('webhook_enabled');
    return setting?.value === 'true';
  }

  /**
   * Check if IP is whitelisted (if whitelist is configured)
   */
  static async isIpAllowed(ipAddress: string): Promise<boolean> {
    const setting = await settingsService.getSetting('webhook_ip_whitelist');
    const whitelist = setting?.value;

    if (!whitelist || whitelist === '[]') {
      // No whitelist configured, allow all IPs
      return true;
    }

    try {
      const allowedIps = JSON.parse(whitelist) as string[];

      // Handle localhost/IPv6 variations
      const normalizedIp = this.normalizeIp(ipAddress);

      return allowedIps.some(allowed =>
        this.normalizeIp(allowed) === normalizedIp ||
        this.isIpInRange(normalizedIp, allowed)
      );
    } catch (error) {
      logger.error('Error parsing IP whitelist:', error);
      return false;
    }
  }

  /**
   * Normalize IP address for comparison
   */
  private static normalizeIp(ip: string): string {
    // Remove IPv6 prefix for IPv4 addresses
    if (ip.startsWith('::ffff:')) {
      return ip.substring(7);
    }

    // Normalize localhost variations
    if (ip === '::1' || ip === '127.0.0.1' || ip === 'localhost') {
      return '127.0.0.1';
    }

    return ip.toLowerCase();
  }

  /**
   * Check if IP is in CIDR range (basic implementation)
   */
  private static isIpInRange(ip: string, range: string): boolean {
    // Simple CIDR check for /24 and /16 ranges
    if (range.includes('/')) {
      const [rangeBase, maskBits] = range.split('/');
      const ipParts = ip.split('.');
      const rangeParts = rangeBase.split('.');

      if (ipParts.length !== 4 || rangeParts.length !== 4) {
        return false;
      }

      const mask = parseInt(maskBits);
      if (mask === 24) {
        // Check first 3 octets
        return ipParts.slice(0, 3).join('.') === rangeParts.slice(0, 3).join('.');
      } else if (mask === 16) {
        // Check first 2 octets
        return ipParts.slice(0, 2).join('.') === rangeParts.slice(0, 2).join('.');
      }
    }

    return false;
  }

  /**
   * Log webhook call for audit trail
   */
  static async logWebhookCall(
    data: {
      endpoint: string;
      method: string;
      ipAddress: string;
      headers: Record<string, unknown>;
      body: unknown;
      responseStatus: number;
      responseBody: Record<string, unknown>;
      error?: string;
      eventName?: string;
    }
  ): Promise<void> {
    try {
      // Keep only headers worth debugging with (PLX-394). Deleting the known
      // secrets one by one kept cookies, forwarding headers and anything a
      // proxy added.
      const sanitizedHeaders: Record<string, unknown> = {};
      for (const name of LOGGED_WEBHOOK_HEADERS) {
        if (data.headers[name] !== undefined) sanitizedHeaders[name] = data.headers[name];
      }

      await pool.query(
        `INSERT INTO webhook_logs
         (endpoint, method, ip_address, headers, body, response_status, response_body, error, event_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          data.endpoint,
          data.method,
          data.ipAddress,
          JSON.stringify(sanitizedHeaders),
          JSON.stringify(data.body),
          data.responseStatus,
          JSON.stringify(data.responseBody),
          data.error,
          data.eventName || null
        ]
      );
    } catch (error) {
      logger.error('Failed to log webhook call:', error);
    }
  }

  /**
   * Clean up old webhook logs
   */
  static async cleanupOldLogs(daysToKeep: number = 30): Promise<void> {
    try {
      // Use parameterized query to prevent SQL injection
      await pool.query(
        `DELETE FROM webhook_logs WHERE created_at < NOW() - INTERVAL '1 day' * $1`,
        [daysToKeep]
      );
    } catch (error) {
      logger.error('Failed to cleanup webhook logs:', error);
    }
  }
}