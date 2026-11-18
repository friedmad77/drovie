/**
 * GraphQL Context Factory
 *
 * Creates the per-request context object for GraphQL resolvers.
 * Handles JWT authentication and creates authorization helpers.
 */

import { Request } from 'express';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import { GraphQLError } from 'graphql';
import { GraphQLContext, GraphQLUser, ContextFactoryOptions } from './types';
import { createDataLoaders } from '../dataloaders';
import { createServiceLogger } from '../../../utils/logger';
import { isAccessTokenCurrent } from '../../auth/accessTokenVersion';

const logger = createServiceLogger('GraphQL');

/**
 * Custom error classes for GraphQL authentication/authorization
 */
export class AuthenticationError extends GraphQLError {
  constructor(message = 'Authentication required') {
    super(message, {
      extensions: {
        code: 'UNAUTHENTICATED',
        http: { status: 401 },
      },
    });
  }
}

export class ForbiddenError extends GraphQLError {
  constructor(message = 'Admin access required') {
    super(message, {
      extensions: {
        code: 'FORBIDDEN',
        http: { status: 403 },
      },
    });
  }
}

/**
 * Extract and verify JWT token from Authorization header
 */
async function extractUser(
  req: Request,
  pool: Pool
): Promise<GraphQLUser | null> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      return null;
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      return null;
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      logger.error('JWT_SECRET not configured');
      return null;
    }

    const decoded = jwt.verify(token, jwtSecret) as { userId: number; tv?: unknown };

    const result = await pool.query(
      'SELECT id, plex_id, username, email, is_admin, plex_token, token_version FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length === 0) {
      logger.warn('User not found for token:', decoded.userId);
      return null;
    }

    const user = result.rows[0];
    if (!isAccessTokenCurrent(decoded, user)) {
      logger.debug('Revoked token for user:', decoded.userId);
      return null;
    }
    return {
      id: user.id,
      plexId: user.plex_id,
      username: user.username,
      email: user.email,
      isAdmin: user.is_admin,
      plexToken: user.plex_token,
    };
  } catch (error) {
    // Log JWT errors at debug level (they're expected for expired/invalid tokens)
    if (error instanceof jwt.TokenExpiredError) {
      logger.debug('JWT expired');
    } else if (error instanceof jwt.JsonWebTokenError) {
      logger.debug('Invalid JWT:', (error as Error).message);
    } else {
      logger.error('Token extraction error:', error);
    }
    return null;
  }
}

/**
 * Create authorization helper functions bound to the current user
 */
function createAuthHelpers(user: GraphQLUser | null) {
  return {
    requireAuth(): GraphQLUser {
      if (!user) {
        throw new AuthenticationError();
      }
      return user;
    },

    requireAdmin(): GraphQLUser {
      if (!user) {
        throw new AuthenticationError();
      }
      if (!user.isAdmin) {
        throw new ForbiddenError();
      }
      return user;
    },

    isAuthenticated(): boolean {
      return user !== null;
    },

    isAdmin(): boolean {
      return user?.isAdmin ?? false;
    },
  };
}

/**
 * Create the context factory function for Apollo Server
 */
export function createContextFactory({ pool }: ContextFactoryOptions) {
  return async ({ req }: { req: Request }): Promise<GraphQLContext> => {
    // Extract user from JWT (if present)
    const user = await extractUser(req, pool);

    // Create DataLoaders for this request (new loaders per request for caching)
    const loaders = createDataLoaders(pool);

    // Create auth helpers bound to this user
    const authHelpers = createAuthHelpers(user);

    return {
      pool,
      user,
      req,
      loaders,
      requestTime: new Date(),
      ...authHelpers,
    };
  };
}
