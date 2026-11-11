import express from 'express';
import { passwordAuthRouter } from './passwordAuth';
import { oauthAuthRouter } from './oauthAuth';
import { tokenAuthRouter } from './tokenAuth';
import { deviceAuthRouter } from './deviceAuth';
import { validationRouter } from './validation';

/**
 * Authentication routes aggregator
 * Combines all authentication-related routes into a single router
 */
const router = express.Router();

// Mount all authentication route modules
router.use(passwordAuthRouter);   // /login
router.use(oauthAuthRouter);      // /plex/pin, /plex/pin/:id, /plex/oauth-login
router.use(tokenAuthRouter);      // /refresh, /check-auto-login, /complete-auto-login
router.use(deviceAuthRouter);     // /devices, /devices/:deviceId
router.use(validationRouter);     // /me, /validate, /logout

export { router as authRouter };