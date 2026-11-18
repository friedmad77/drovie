import express from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../../../shared/database/db';
import { refreshTokenService } from '../services/refreshTokenService';
import { authService } from '../services/authService';
import { getDeviceInfo } from './helpers';
import { createServiceLogger } from '../../../utils/logger';
import { tokenVersionOf } from '../../../shared/auth/accessTokenVersion';

const logger = createServiceLogger('TokenAuth');

const router = express.Router();

/**
 * Refresh token endpoint for automatic login
 */
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({ error: 'Refresh token required' });
    }

    const deviceInfo = getDeviceInfo(req);
    const result = await refreshTokenService.validateAndRotateToken(refreshToken, deviceInfo);

    if (!result.valid || !result.userId || !result.newToken) {
      return res.status(401).json({ error: 'Invalid or expired refresh token' });
    }

    // Get user data using AuthService
    const dbUser = await authService.getUserById(result.userId);

    if (!dbUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Generate new JWT
    const jwtToken = authService.generateJwtToken(dbUser);

    // Update last login
    await authService.updateLastLogin(dbUser.id);

    // Build response using AuthService
    const response = authService.buildAuthResponse(
      dbUser,
      jwtToken,
      result.newToken,
      'Token refreshed successfully'
    );

    res.json({
      ...response,
      user: {
        ...response.user,
        thumb: dbUser.thumb,
        hasPlexToken: !!dbUser.plex_token
      }
    });
  } catch (error) {
    logger.error('Refresh token error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * Check if user can auto-login (has valid refresh token) without logging them in
 */
router.post('/check-auto-login', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.json({ canAutoLogin: false });
    }

    const deviceInfo = getDeviceInfo(req);
    const result = await refreshTokenService.validateAndRotateToken(refreshToken, deviceInfo);

    if (!result.valid || !result.userId) {
      return res.json({ canAutoLogin: false });
    }

    // Get user data without logging them in
    const userResult = await pool.query('SELECT * FROM users WHERE id = $1', [result.userId]);

    if (userResult.rows.length === 0) {
      return res.json({ canAutoLogin: false });
    }

    const dbUser = userResult.rows[0];

    // Return user info and new refresh token (since we rotated it)
    res.json({
      canAutoLogin: true,
      refreshToken: result.newToken, // Return the rotated token
      user: {
        id: dbUser.id,
        username: dbUser.username,
        title: dbUser.title,
        email: dbUser.email,
        thumb: dbUser.thumb,
        isAdmin: dbUser.is_admin
      }
    });
  } catch (error) {
    logger.error('Check auto-login error:', error);
    res.json({ canAutoLogin: false });
  }
});

/**
 * Complete auto-login (convert refresh token to full session)
 */
router.post('/complete-auto-login', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({ error: 'Refresh token required' });
    }

    const deviceInfo = getDeviceInfo(req);
    const result = await refreshTokenService.validateAndRotateToken(refreshToken, deviceInfo);

    if (!result.valid || !result.userId || !result.newToken) {
      return res.status(401).json({ error: 'Invalid or expired refresh token' });
    }

    // Get user data
    const userResult = await pool.query('SELECT * FROM users WHERE id = $1', [result.userId]);

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const dbUser = userResult.rows[0];

    // Generate new JWT
    const jwtToken = jwt.sign(
      {
        userId: dbUser.id,
        plexId: dbUser.plex_id,
        username: dbUser.username,
        isAdmin: dbUser.is_admin,
        tv: tokenVersionOf(dbUser)
      },
      process.env.JWT_SECRET!,
      { expiresIn: '1d' }
    );

    // Update last login
    await pool.query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [dbUser.id]);

    res.json({
      message: 'Auto-login successful',
      token: jwtToken,
      refreshToken: result.newToken,
      user: {
        id: dbUser.id,
        username: dbUser.username,
        title: dbUser.title,
        email: dbUser.email,
        thumb: dbUser.thumb,
        isAdmin: dbUser.is_admin,
        hasPlexToken: !!dbUser.plex_token
      }
    });
  } catch (error) {
    logger.error('Complete auto-login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as tokenAuthRouter };
