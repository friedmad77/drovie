import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../database/db';
import { createServiceLogger } from '../../utils/logger';
import { isInternalRequest } from '../utils/internalRequestToken';
import { isAccessTokenCurrent } from '../auth/accessTokenVersion';

const logger = createServiceLogger('Auth');

interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    plexId: number;
    username: string;
    email?: string;
    isAdmin: boolean;
    plexToken?: string;
  };
}

export const authenticateToken = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'Access token required' });
    }


    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number; tv?: unknown };
    
    const userResult = await pool.query('SELECT * FROM users WHERE id = $1', [decoded.userId]);
    
    if (userResult.rows.length === 0) {
      return res.status(401).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];
    if (!isAccessTokenCurrent(decoded, user)) {
      return res.status(401).json({ error: 'Token revoked' });
    }
    req.user = {
      id: user.id,
      plexId: user.plex_id,
      username: user.username,
      email: user.email,
      isAdmin: user.is_admin,
      plexToken: user.plex_token
    };

    next();
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Authentication failed';
    logger.error('Authentication error:', errorMessage);

    // Provide more specific error messages for debugging
    if (errorMessage.includes('jwt expired')) {
      return res.status(401).json({ error: 'jwt expired' });
    } else if (errorMessage.includes('jwt malformed')) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    } else {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
  }
};

export const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {

  if (!req.user?.isAdmin) {
    logger.warn('Admin access denied for user ID:', req.user?.id, 'username:', req.user?.username);
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

/**
 * Gate for the browse routers (PLX-398): a signed-in user, or this server
 * calling itself over loopback via `internalGet`. A request with a bearer
 * token always goes through `authenticateToken` so `req.user` is set.
 */
export const requireSignedIn = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.headers.authorization && isInternalRequest(req)) return next();
  return authenticateToken(req, res, next);
};

// Alias for authenticateToken (commonly used name)
export const requireAuth = authenticateToken;

export { AuthenticatedRequest };