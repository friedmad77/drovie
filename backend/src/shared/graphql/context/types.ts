/**
 * GraphQL Context Types
 *
 * Defines the shape of the context object passed to all resolvers.
 * Context is created per-request and contains:
 * - Authenticated user (if any)
 * - Database pool
 * - DataLoaders for N+1 prevention
 * - Authorization helpers
 */

import { Pool } from 'pg';
import { Request } from 'express';
import { DataLoaders } from '../dataloaders';

/**
 * Authenticated user shape (matches existing REST auth)
 */
export interface GraphQLUser {
  id: number;
  plexId: number;
  username: string;
  email?: string;
  isAdmin: boolean;
  plexToken?: string;
}

/**
 * GraphQL context passed to all resolvers
 */
export interface GraphQLContext {
  /** Database connection pool */
  pool: Pool;

  /** Authenticated user, null if not authenticated */
  user: GraphQLUser | null;

  /** Original Express request (for headers, IP, etc.) */
  req: Request;

  /** DataLoaders for batching database queries */
  loaders: DataLoaders;

  /** Request timestamp for consistent timestamps */
  requestTime: Date;

  // ============================================
  // Authorization Helpers
  // ============================================

  /**
   * Throws AuthenticationError if user is not authenticated.
   * Use in resolvers: context.requireAuth()
   */
  requireAuth: () => GraphQLUser;

  /**
   * Throws ForbiddenError if user is not an admin.
   * Also requires authentication.
   * Use in resolvers: context.requireAdmin()
   */
  requireAdmin: () => GraphQLUser;

  /**
   * Returns true if user is authenticated
   */
  isAuthenticated: () => boolean;

  /**
   * Returns true if user is authenticated and is admin
   */
  isAdmin: () => boolean;
}

/**
 * Context factory options
 */
export interface ContextFactoryOptions {
  pool: Pool;
}
