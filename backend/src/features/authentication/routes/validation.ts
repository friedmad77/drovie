import express from 'express';
import { pool } from '../../../shared/database/db';
import plexAuthService from '../../plex/services/plexAuthService';
import { refreshTokenService } from '../services/refreshTokenService';
import { authService } from '../services/authService';
import { getDeviceInfo } from './helpers';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Validation');

const router = express.Router();

/**
 * Get current user information from JWT token
 */
router.get('/me', async (req, res) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const decoded = authService.verifyJwtToken(token);

    if (!decoded) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    const user = await authService.getUserById(decoded.userId);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Try to get rich profile data from personal Plex token
    let enrichedUser = {
      id: user.id,
      username: user.username,
      title: user.title,
      email: user.email,
      thumb: user.thumb,
      isAdmin: user.is_admin,
      // SECURITY (F-5): expose only whether a Plex token exists, never the value.
      // The frontend uses this purely as a presence flag to gate features; the
      // backend uses the stored token server-side.
      hasPlexToken: !!user.plex_token
    };

    if (user.plex_token) {
      try {
        const plexProfile = await plexAuthService.validateUserToken(user.plex_token);
        if (plexProfile) {
          const profile = plexProfile as { title?: string; friendlyName?: string; email?: string; thumb?: string };
          enrichedUser = {
            ...enrichedUser,
            title: profile.title || profile.friendlyName || user.title,
            email: profile.email || user.email,
            thumb: profile.thumb || user.thumb
          };
        }
      } catch (error) {
        logger.info('Could not fetch enriched profile for user:', user.id, error);
      }
    }

    res.json(enrichedUser);
  } catch (error) {
    logger.error('Token verification error:', error);
    res.status(401).json({ error: 'Invalid token' });
  }
});

/**
 * Validate JWT token
 */
router.post('/validate', async (req, res) => {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ valid: false, error: 'No token provided' });
    }

    const decoded = authService.verifyJwtToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    const userResult = await pool.query('SELECT id FROM users WHERE id = $1', [decoded.userId]);

    if (userResult.rows.length === 0) {
      return res.status(401).json({ valid: false, error: 'User not found' });
    }

    res.json({ valid: true });
  } catch {
    res.status(401).json({ valid: false, error: 'Invalid token' });
  }
});

/**
 * Logout endpoint with refresh token revocation
 */
router.post('/logout', async (req, res) => {
  try {
    const { refreshToken, logoutAllDevices } = req.body;
    const authHeader = req.headers.authorization;

    // Get user ID and username from JWT if available
    let userId;
    let username;
    if (authHeader) {
      try {
        const token = authHeader.replace('Bearer ', '');
        const decoded = authService.verifyJwtToken(token);
        if (decoded) {
          userId = decoded.userId;
          username = decoded.username;
        }
      } catch {
        // JWT might be expired, continue with refresh token
      }
    }

    if (refreshToken) {
      const deviceInfo = getDeviceInfo(req);

      if (logoutAllDevices && userId) {
        // Revoke all tokens for user
        await refreshTokenService.revokeAllUserTokens(userId, 'logout_all');
      } else {
        // Just revoke this device's token
        if (userId) {
          await refreshTokenService.revokeTokenByDevice(userId, deviceInfo.deviceId, 'logout');
        }
      }
    }

    // Log logout event if we have user information
    if (userId && username) {
      // Get user for AuthService logging
      const user = await authService.getUserById(userId);
      if (user) {
        await authService.logAuthEvent('logout', user, {
          logout_all_devices: !!logoutAllDevices
        }, req);
      }
    }

    res.json({ message: 'Logout successful' });
  } catch (error) {
    logger.error('Logout error:', error);
    res.json({ message: 'Logout successful' }); // Always succeed for logout
  }
});

export { router as validationRouter };
