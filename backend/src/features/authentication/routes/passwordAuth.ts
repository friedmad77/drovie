import express from 'express';
import plexAuthService from '../../plex/services/plexAuthService';
import { authService } from '../services/authService';
import { resolveServerOwner, ensureAdmin, setupCodeRefusal } from '../../setup/services/ownerService';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('PasswordAuth');
const router = express.Router();

/**
 * Password-based login endpoint
 * Supports both username/password and Plex token authentication
 */
router.post('/login', async (req, res) => {
  try {
    const { username, password, plexToken, rememberMe, setupCode } = req.body;

    // Plex token authentication. Identity comes ONLY from plex.tv's answer for
    // the token — never from the request body — and the account must pass the
    // same server-membership + owner checks as the OAuth route. A token being
    // valid on plex.tv proves only that it belongs to *some* Plex account.
    if (plexToken) {
      const account = await plexAuthService.validateUserToken(plexToken);
      if (!account) {
        return res.status(401).json({ error: 'Invalid Plex token' });
      }

      const plexUser = {
        id: account.id,
        uuid: account.uuid,
        username: account.username || account.email.split('@')[0],
        title: account.title || account.username || account.email.split('@')[0],
        email: account.email,
        thumb: account.thumb
      };

      const { isOwner: isServerOwner, setupCodeProblem } = await resolveServerOwner(plexUser, { setupCode });
      if (setupCodeProblem) {
        return res.status(403).json(setupCodeRefusal(setupCodeProblem));
      }

      // The owner always has access to their own server (and before the setup
      // wizard picks a server there is nothing to check membership against).
      if (!isServerOwner) {
        try {
          const isAuthorized = await plexAuthService.isUserAuthorizedOnServer({
            plexId: plexUser.id,
            username: plexUser.username,
            email: plexUser.email,
            title: plexUser.title,
            loginUsername: plexUser.username
          });

          if (!isAuthorized) {
            logger.info(`Access denied for token user ${plexUser.username} (${plexUser.email}) - not authorized on Plex server`);
            return res.status(403).json({
              error: 'Access denied. You do not have access to this Plex server. Please contact the server owner to request access.'
            });
          }
        } catch (error) {
          logger.error('Server authorization check failed:', error);
          return res.status(500).json({
            error: 'Unable to verify server access. Please try again later.'
          });
        }
      }

      // Non-owners get their server-scoped token, matching the OAuth route.
      let serverScopedToken = plexToken;
      if (!isServerOwner) {
        const sharedToken = await plexAuthService.getSharedUserServerToken(plexUser.id);
        if (sharedToken) {
          serverScopedToken = sharedToken;
        }
      }

      let dbUser = await authService.upsertUserWithToken(plexUser, serverScopedToken, isServerOwner);
      if (isServerOwner && !dbUser.is_admin) {
        await ensureAdmin(dbUser.id);
        dbUser = { ...dbUser, is_admin: true };
      }
      const jwtToken = authService.generateJwtToken(dbUser);
      const refreshToken = await authService.createRefreshTokenIfNeeded(rememberMe, dbUser.id, req);

      await authService.logAuthEvent('login', dbUser, {
        login_method: 'plex_token',
        remember_me: !!rememberMe
      }, req);

      const response = authService.buildAuthResponse(dbUser, jwtToken, refreshToken);
      return res.json({
        ...response,
        user: {
          ...response.user,
          thumb: dbUser.thumb,
          hasPlexToken: true
        }
      });
    }

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required (or provide plexToken)' });
    }

    const authResult = await plexAuthService.authenticateUser(username, password);
    if (!authResult) {
      logger.error(`Authentication failed for user: ${username} - Check server logs for detailed error information`);
      return res.status(401).json({
        error: 'Unable to authenticate with Plex. This could be due to:\n• Incorrect username or password\n• Plex.tv service temporarily unavailable\n• Network connectivity issues\n\nIf you have 2FA enabled, you may need to use a Plex app password instead of your regular password.\n\nCheck the server logs for more details.'
      });
    }

    const { user, authToken } = authResult;

    // Owner: PLEX_SERVER_OWNER_* override, the recorded owner, or the first
    // sign-in on a fresh install (the setup-wizard claim).
    const { isOwner: isServerOwner, setupCodeProblem } = await resolveServerOwner(user, { loginUsername: username, setupCode });
    if (setupCodeProblem) {
      return res.status(403).json(setupCodeRefusal(setupCodeProblem));
    }

    // Check if user is authorized on the Plex server. The owner always is.
    if (!isServerOwner) try {
      const isAuthorized = await plexAuthService.isUserAuthorizedOnServer({
        plexId: user.id,
        username: user.username,
        email: user.email,
        title: user.title,
        loginUsername: username
      });

      if (!isAuthorized) {
        logger.info(`Access denied for user ${username} (${user.email}) - not authorized on Plex server`);
        return res.status(403).json({
          error: 'Access denied. You do not have access to this Plex server. Please contact the server owner to request access.'
        });
      }

      logger.info('Server authorization check passed for user:', username, `(${user.email})`);
    } catch (error) {
      logger.error('Server authorization check failed:', error);
      return res.status(500).json({
        error: 'Unable to verify server access. Please try again later.'
      });
    }

    // Use AuthService to handle user upsert
    let dbUser = await authService.upsertUserWithToken(user, authToken, isServerOwner);
    if (isServerOwner && !dbUser.is_admin) {
      await ensureAdmin(dbUser.id);
      dbUser = { ...dbUser, is_admin: true };
    }

    // Generate JWT token
    const jwtToken = authService.generateJwtToken(dbUser);

    // Create refresh token if rememberMe is enabled
    const refreshToken = await authService.createRefreshTokenIfNeeded(rememberMe, dbUser.id, req);

    // Log successful login
    await authService.logAuthEvent('login', dbUser, {
      login_method: 'plex_credentials',
      remember_me: !!rememberMe
    }, req);

    // Build and return response
    const response = authService.buildAuthResponse(dbUser, jwtToken, refreshToken);
    res.json({
      ...response,
      user: {
        ...response.user,
        thumb: dbUser.thumb,
        hasPlexToken: !!authToken
      }
    });
  } catch (error) {
    logger.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as passwordAuthRouter };
