import crypto from 'crypto';
import { pool } from '../../../shared/database/db';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('RefreshToken');

export interface RefreshTokenData {
  id: number;
  user_id: number;
  token_hash: string;
  device_id: string;
  device_name?: string;
  user_agent?: string;
  ip_address?: string;
  created_at: Date;
  last_used_at: Date;
  expires_at: Date;
  revoked: boolean;
  previous_token_hash?: string | null;
  rotated_at?: Date | null;
}

export interface DeviceInfo {
  deviceId: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
}

class RefreshTokenService {
  private readonly TOKEN_LENGTH = 64;
  private readonly DEFAULT_EXPIRY_DAYS = 30;
  private readonly INACTIVITY_DAYS = 30;
  // After rotation, the replaced token stays valid this long so a concurrent
  // or retried refresh from the same client doesn't get a hard 401
  private readonly ROTATION_GRACE_SECONDS = 60;

  /**
   * Generate a cryptographically secure refresh token
   */
  private generateRefreshToken(): string {
    return crypto.randomBytes(this.TOKEN_LENGTH).toString('hex');
  }

  /**
   * Hash a refresh token for secure storage
   */
  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Generate a device fingerprint from user agent and other factors
   * Note: Removed timestamp to ensure consistent device IDs
   */
  generateDeviceId(userAgent: string, ipAddress: string): string {
    // Use consistent factors that don't change between requests
    const deviceData = `${userAgent}:${ipAddress}`;
    return crypto.createHash('sha256').update(deviceData).digest('hex').substring(0, 32);
  }

  /**
   * Extract device name from user agent
   */
  /*
  private _extractDeviceName(userAgent: string): string {
    try {
      // Basic device/browser detection
      if (userAgent.includes('Chrome')) {
        if (userAgent.includes('Windows')) return 'Chrome on Windows';
        if (userAgent.includes('Mac')) return 'Chrome on Mac';
        if (userAgent.includes('Linux')) return 'Chrome on Linux';
        return 'Chrome Browser';
      }
      if (userAgent.includes('Firefox')) {
        if (userAgent.includes('Windows')) return 'Firefox on Windows';
        if (userAgent.includes('Mac')) return 'Firefox on Mac';
        return 'Firefox Browser';
      }
      if (userAgent.includes('Safari') && !userAgent.includes('Chrome')) {
        return 'Safari Browser';
      }
      if (userAgent.includes('Edge')) {
        return 'Edge Browser';
      }
      return 'Unknown Device';
    } catch {
      return 'Unknown Device';
    }
  }
  */

  /**
   * Create a new refresh token for a user and device
   * Race-condition safe: handles multiple simultaneous login attempts gracefully
   */
  async createRefreshToken(userId: number, deviceInfo: DeviceInfo): Promise<string> {
    const token = this.generateRefreshToken();
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.DEFAULT_EXPIRY_DAYS);

    // Use a transaction with proper isolation to prevent race conditions
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Check device limit before inserting
      await this.enforceDeviceLimit(userId);

      // Delete any existing tokens for this user/device combination
      // This is safer than UPDATE + INSERT because it avoids unique constraint violations
      // when multiple OAuth attempts happen simultaneously
      await client.query(`
        DELETE FROM refresh_tokens
        WHERE user_id = $1 AND device_id = $2
      `, [userId, deviceInfo.deviceId]);

      // Insert new refresh token - now guaranteed to not conflict
      await client.query(`
        INSERT INTO refresh_tokens (
          user_id, token_hash, device_id, device_name, user_agent, ip_address, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        userId,
        tokenHash,
        deviceInfo.deviceId,
        deviceInfo.deviceName,
        deviceInfo.userAgent,
        deviceInfo.ipAddress,
        expiresAt
      ]);

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Failed to create refresh token:', error);
      throw error;
    } finally {
      client.release();
    }

    return token;
  }

  /**
   * Validate and rotate a refresh token
   */
  async validateAndRotateToken(token: string, deviceInfo: DeviceInfo): Promise<{ valid: boolean; userId?: number; newToken?: string }> {
    const tokenHash = this.hashToken(token);

    // Find the token. Also accept the previous hash for a short grace window
    // after rotation, so a concurrent/retried refresh doesn't kill the session.
    const result = await pool.query(`
      SELECT rt.*, u.id as user_id, u.username
      FROM refresh_tokens rt
      JOIN users u ON rt.user_id = u.id
      WHERE (
        rt.token_hash = $1
        OR (rt.previous_token_hash = $1 AND rt.rotated_at > NOW() - make_interval(secs => $2))
      )
      AND rt.revoked = FALSE AND rt.expires_at > NOW()
      LIMIT 1
    `, [tokenHash, this.ROTATION_GRACE_SECONDS]);

    if (result.rows.length === 0) {
      return { valid: false };
    }

    const tokenData = result.rows[0] as RefreshTokenData & { username: string };

    // Check if token is too old (inactivity check)
    const lastUsed = new Date(tokenData.last_used_at);
    const inactivityLimit = new Date();
    inactivityLimit.setDate(inactivityLimit.getDate() - this.INACTIVITY_DAYS);
    
    if (lastUsed < inactivityLimit) {
      await this.revokeToken(tokenData.id, 'inactivity');
      return { valid: false };
    }

    // Verify device matches (basic security check)
    if (tokenData.device_id !== deviceInfo.deviceId) {
      logger.warn(`Device mismatch for token ${tokenData.id}: expected ${tokenData.device_id}, got ${deviceInfo.deviceId}`);
      // Update the device ID to the current one (handles browser updates, etc.)
      await pool.query(`
        UPDATE refresh_tokens 
        SET device_id = $1 
        WHERE id = $2
      `, [deviceInfo.deviceId, tokenData.id]);
    }

    // Token is valid - rotate it
    const newToken = this.generateRefreshToken();
    const newTokenHash = this.hashToken(newToken);

    // Update the token with the new hash, keep the outgoing hash valid for the
    // grace window, and slide expiry forward so active devices stay logged in
    await pool.query(`
      UPDATE refresh_tokens
      SET token_hash = $1,
          previous_token_hash = $2,
          rotated_at = NOW(),
          last_used_at = NOW(),
          expires_at = NOW() + make_interval(days => $3),
          user_agent = $4,
          ip_address = $5
      WHERE id = $6
    `, [newTokenHash, tokenData.token_hash, this.DEFAULT_EXPIRY_DAYS, deviceInfo.userAgent, deviceInfo.ipAddress, tokenData.id]);

    return {
      valid: true,
      userId: tokenData.user_id,
      newToken
    };
  }

  /**
   * Revoke a specific refresh token
   */
  async revokeToken(tokenId: number, reason: string = 'manual'): Promise<void> {
    await pool.query(`
      UPDATE refresh_tokens 
      SET revoked = TRUE, revoked_at = NOW(), revoked_reason = $1
      WHERE id = $2
    `, [reason, tokenId]);
  }

  /**
   * Revoke all tokens for a specific device
   */
  async revokeTokenByDevice(userId: number, deviceId: string, reason: string = 'manual'): Promise<void> {
    await pool.query(`
      UPDATE refresh_tokens
      SET revoked = TRUE, revoked_at = NOW(), revoked_reason = $1
      WHERE user_id = $2 AND device_id = $3 AND revoked = FALSE
    `, [reason, userId, deviceId]);
  }

  /**
   * Revoke a single device token by its row id, scoped to the owning user.
   * getUserDevices() exposes the row `id` as the device identifier, so the
   * device-revoke endpoint must match on `id` (not the device_id hash).
   * Returns true if a row was actually revoked.
   */
  async revokeTokenById(userId: number, id: number, reason: string = 'manual'): Promise<boolean> {
    const result = await pool.query(`
      UPDATE refresh_tokens
      SET revoked = TRUE, revoked_at = NOW(), revoked_reason = $1
      WHERE id = $2 AND user_id = $3 AND revoked = FALSE
    `, [reason, id, userId]);
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Revoke all tokens for a user (logout from all devices)
   */
  async revokeAllUserTokens(userId: number, reason: string = 'manual'): Promise<void> {
    await pool.query(`
      UPDATE refresh_tokens 
      SET revoked = TRUE, revoked_at = NOW(), revoked_reason = $1
      WHERE user_id = $2 AND revoked = FALSE
    `, [reason, userId]);
    // Access tokens already issued stop working too (PLX-399).
    await pool.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [userId]);
  }

  /**
   * Get all active devices for a user
   */
  async getUserDevices(userId: number): Promise<Array<{
    id: number;
    deviceName: string;
    lastUsed: Date;
    createdAt: Date;
    ipAddress?: string;
    isCurrent?: boolean;
  }>> {
    const result = await pool.query(`
      SELECT id, device_name, last_used_at, created_at, ip_address, device_id
      FROM refresh_tokens 
      WHERE user_id = $1 AND revoked = FALSE AND expires_at > NOW()
      ORDER BY last_used_at DESC
    `, [userId]);

    return result.rows.map(row => ({
      id: row.id,
      deviceName: row.device_name || 'Unknown Device',
      lastUsed: row.last_used_at,
      createdAt: row.created_at,
      ipAddress: row.ip_address
    }));
  }

  /**
   * Enforce device limit per user
   */
  private async enforceDeviceLimit(userId: number): Promise<void> {
    const maxDevices = 5; // TODO: Get from settings
    
    const result = await pool.query(`
      SELECT COUNT(*) as count 
      FROM refresh_tokens 
      WHERE user_id = $1 AND revoked = FALSE AND expires_at > NOW()
    `, [userId]);

    const currentCount = parseInt(result.rows[0].count);
    
    if (currentCount >= maxDevices) {
      // Revoke the oldest tokens
      await pool.query(`
        UPDATE refresh_tokens 
        SET revoked = TRUE, revoked_at = NOW(), revoked_reason = 'device_limit'
        WHERE user_id = $1 AND revoked = FALSE 
        AND id IN (
          SELECT id FROM refresh_tokens 
          WHERE user_id = $1 AND revoked = FALSE AND expires_at > NOW()
          ORDER BY last_used_at ASC 
          LIMIT 1
        )
      `, [userId]);
    }
  }

  /**
   * Clean up expired and old revoked tokens
   */
  async cleanupExpiredTokens(): Promise<void> {
    // Delete tokens expired more than 30 days ago
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    await pool.query(`
      DELETE FROM refresh_tokens 
      WHERE (expires_at < NOW() OR (revoked = TRUE AND revoked_at < $1))
    `, [thirtyDaysAgo]);
  }
}

export const refreshTokenService = new RefreshTokenService();