import jwt from 'jsonwebtoken';
import { Request } from 'express';
import axios from 'axios';
import { pool } from '../../../shared/database/db';
import { refreshTokenService } from './refreshTokenService';
import auditLogService from '../../admin/services/auditLogService';
import { createServiceLogger } from '../../../utils/logger';
import { tokenVersionOf } from '../../../shared/auth/accessTokenVersion';

const logger = createServiceLogger('AuthService');

interface PlexUser {
  id: string | number;  // Plex API can return either
  uuid: string;
  username: string;
  title: string;
  email: string;
  thumb?: string;
}

interface DatabaseUser {
  id: number;
  plex_id: string;
  plex_uuid: string;
  username: string;
  title?: string;
  email?: string;
  thumb?: string;
  plex_token: string;
  is_admin: boolean;
  token_version?: number;
  last_login: Date;
  created_at: Date;
  updated_at: Date;
}

interface JwtPayload {
  userId: number;
  username: string;
  userTitle: string;
  isAdmin: boolean;
  /** token_version at issue (PLX-399). */
  tv?: number;
}

interface AuthResponse {
  message: string;
  token: string;
  refreshToken?: string;
  user: {
    id: number;
    username: string;
    title?: string;
    email?: string;
    isAdmin: boolean;
  };
}

export class AuthService {
  /**
   * Upsert user in database with Plex authentication token
   * This consolidates the duplicated user creation/update logic
   */
  async upsertUserWithToken(
    plexUser: PlexUser,
    authToken: string,
    isAdmin: boolean = false
  ): Promise<DatabaseUser> {
    // Ensure ID is string for database storage
    const plexId = String(plexUser.id);

    // Check if user exists
    const existingUserResult = await pool.query(
      'SELECT * FROM users WHERE plex_id = $1',
      [plexId]
    );

    let dbUser: DatabaseUser;

    if (existingUserResult.rows.length > 0) {
      // Update existing user
      await pool.query(
        'UPDATE users SET plex_token = $1, last_login = CURRENT_TIMESTAMP WHERE plex_id = $2',
        [authToken, plexId]
      );
      dbUser = existingUserResult.rows[0];
    } else {
      // Create new user
      const insertResult = await pool.query(
        `INSERT INTO users (plex_id, plex_uuid, username, title, email, thumb, plex_token, is_admin, last_login)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
         RETURNING *`,
        [
          plexId,
          plexUser.uuid,
          plexUser.username,
          plexUser.title,
          plexUser.email,
          plexUser.thumb,
          authToken,
          isAdmin
        ]
      );
      dbUser = insertResult.rows[0];
    }

    return dbUser;
  }

  /**
   * Generate JWT token for user
   * Centralizes JWT creation logic
   */
  generateJwtToken(user: DatabaseUser): string {
    const payload: JwtPayload = {
      userId: user.id,
      username: user.username,
      userTitle: user.title || user.username,
      isAdmin: user.is_admin,
      tv: tokenVersionOf(user)
    };

    return jwt.sign(
      payload,
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );
  }

  /**
   * Create refresh token if remember me is enabled
   * Consolidates refresh token creation logic
   */
  async createRefreshTokenIfNeeded(
    rememberMe: boolean,
    userId: number,
    req: Request
  ): Promise<string | undefined> {
    if (!rememberMe) {
      return undefined;
    }

    const deviceInfo = this.getDeviceInfo(req);
    return await refreshTokenService.createRefreshToken(userId, deviceInfo);
  }

  /**
   * Check if user is authorized on this Plex server
   * Consolidates server authorization logic
   */
  async checkServerAuthorization(
    user: PlexUser,
    authToken: string
  ): Promise<{ isAuthorized: boolean; isServerOwner: boolean }> {
    try {
      const PLEX_URL = process.env.PLEX_URL;

      if (!PLEX_URL) {
        logger.debug('PLEX_URL not configured, skipping server authorization check');
        return { isAuthorized: true, isServerOwner: false };
      }

      // First, check if this user is the server owner
      const serverResponse = await axios.get(`${PLEX_URL}`, {
        headers: {
          'X-Plex-Token': authToken,
          'Accept': 'application/json'
        },
        timeout: 10000
      });

      const serverOwner = serverResponse.data?.MediaContainer?.machineIdentifier ? true : false;

      if (serverOwner) {
        logger.info(`User "${user.username}" is the Plex server owner`);
        return { isAuthorized: true, isServerOwner: true };
      }

      // If not the owner, check if they have access to the server
      const usersResponse = await axios.get(`${PLEX_URL}/api/users`, {
        headers: {
          'X-Plex-Token': authToken,
          'Accept': 'application/json'
        },
        timeout: 10000
      });

      const hasAccess = usersResponse.data?.MediaContainer?.User?.some(
         
        (u: any) => u.username === user.username || u.email === user.email
      );

      if (!hasAccess) {
        logger.warn(`User "${user.username}" is not authorized on this Plex server`);
        return { isAuthorized: false, isServerOwner: false };
      }

      logger.info(`User "${user.username}" is authorized on this Plex server`);
      return { isAuthorized: true, isServerOwner: false };

     
    } catch (error: any) {
      logger.error('Error checking server authorization:', error.message);

      // If we can't verify, err on the side of caution
      if (error.response?.status === 401) {
        return { isAuthorized: false, isServerOwner: false };
      }

      // For other errors (network, timeout), allow the login
      // The user authenticated with Plex, we just can't verify server access
      logger.warn('Could not verify server access, allowing login');
      return { isAuthorized: true, isServerOwner: false };
    }
  }

  /**
   * Log authentication event to audit log
   * Centralizes audit logging logic
   */
  async logAuthEvent(
     
    eventType: any,
    user: DatabaseUser,
    eventData: Record<string, unknown>,
    req: Request
  ): Promise<void> {
    const requestContext = auditLogService.extractRequestContext(req);

    await auditLogService.logEventDirect({
      user_id: user.id,
      username: user.username,
      event_type: eventType,
      event_category: 'authentication',
      event_data: {
        ...eventData,
        ...requestContext
      }
    });
  }

  /**
   * Build standardized authentication response
   * Ensures consistent response format across all auth endpoints
   */
  buildAuthResponse(
    user: DatabaseUser,
    token: string,
    refreshToken?: string,
    message: string = 'Login successful'
  ): AuthResponse {
    return {
      message,
      token,
      refreshToken,
      user: {
        id: user.id,
        username: user.username,
        title: user.title,
        email: user.email,
        isAdmin: user.is_admin
      }
    };
  }

  /**
   * Get user by ID from database
   * Consolidates user lookup logic
   */
  async getUserById(userId: number): Promise<DatabaseUser | null> {
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);

    if (result.rows.length === 0) {
      return null;
    }

    return result.rows[0];
  }

  /**
   * Update user's last login timestamp
   * Consolidates last login update logic
   */
  async updateLastLogin(userId: number): Promise<void> {
    await pool.query(
      'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1',
      [userId]
    );
  }

  /**
   * Verify JWT token and extract payload
   * Centralizes JWT verification logic
   */
  verifyJwtToken(token: string): JwtPayload | null {
    try {
      return jwt.verify(token, process.env.JWT_SECRET!) as JwtPayload;
    } catch {
      return null;
    }
  }

  /**
   * Extract device information from request
   * Helper method for device tracking
   */
  private getDeviceInfo(req: Request): { deviceId: string; deviceName: string; userAgent: string; ipAddress: string } {
    const userAgent = req.get('User-Agent') || 'Unknown';
    const ipAddress = (req.ip || req.socket.remoteAddress || '127.0.0.1').replace('::ffff:', '');

    const deviceId = refreshTokenService.generateDeviceId(userAgent, ipAddress);
    const deviceName = this.extractDeviceName(userAgent);

    return { deviceId, deviceName, userAgent, ipAddress };
  }

  /**
   * Extract device name from user agent
   */
  private extractDeviceName(userAgent: string): string {
    try {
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
}

// Export singleton instance
export const authService = new AuthService();