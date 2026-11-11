import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../database/db';
import { createServiceLogger } from '../../utils/logger';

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


    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number };
    
    const userResult = await pool.query('SELECT * FROM users WHERE id = $1', [decoded.userId]);
    
    if (userResult.rows.length === 0) {
      return res.status(401).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];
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

// Alias for authenticateToken (commonly used name)
export const requireAuth = authenticateToken;

export { AuthenticatedRequest };