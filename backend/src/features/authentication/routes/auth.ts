/**
 * Authentication Routes
 *
 * This file now serves as a re-export of the modularized authentication routes.
 * The monolithic auth.ts has been split into focused route files:
 *
 * - passwordAuth.ts: Password-based login endpoints
 * - oauthAuth.ts: OAuth PIN flow endpoints
 * - tokenAuth.ts: Refresh token operations
 * - deviceAuth.ts: Device management endpoints
 * - validation.ts: Token validation and user info
 *
 * All routes are aggregated in ./routes/index.ts
 */

export { authRouter } from './index';