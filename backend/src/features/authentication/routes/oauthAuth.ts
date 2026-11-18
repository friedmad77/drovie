import express from 'express';
import plexAuthService from '../../plex/services/plexAuthService';
import { authService } from '../services/authService';
import { resolveServerOwner, ensureAdmin, setupCodeRefusal } from '../../setup/services/ownerService';
import {
  LEGACY_PLEX_CLIENT_ID,
  authorizePoll,
  getInstallPlexClientId,
  registerPin,
} from '../services/plexPinRegistry';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('OAuthAuth');
const router = express.Router();

/**
 * Create a Plex OAuth PIN for authentication.
 * - Web: no body or forLink=false → strong=true (long code for app.plex.tv/auth redirect).
 * - TV/device: forLink=true → no strong (4-digit code for plex.tv/link).
 * forLink is read from: query (?forLink=true), body ({ forLink: true }), or header (X-PlexDrop-For-Link: true).
 *
 * v2 flow (PLX-400), opted into with body { flow: 2 } or header X-Drovie-Pin-Flow: 2:
 * the PIN is created under this install's own client identifier, and the
 * response adds `clientIdentifier` (use it as `clientID` in the app.plex.tv
 * URL) and `pollSecret` (send it as X-Drovie-Pin-Secret when polling).
 * Without the opt-in the legacy identifier is used, so older iOS builds that
 * hardcode it keep working.
 */
router.post('/plex/pin', async (req, res) => {
  try {
    const body = (req.body ?? {}) as { forLink?: boolean; flow?: number };
    const forLink =
      req.query.forLink === 'true' ||
      body.forLink === true ||
      req.get('X-PlexDrop-For-Link') === 'true';
    const v2 = body.flow === 2 || req.get('X-Drovie-Pin-Flow') === '2';
    const clientIdentifier = v2
      ? await getInstallPlexClientId()
      : (process.env.PLEX_CLIENT_IDENTIFIER?.trim() || LEGACY_PLEX_CLIENT_ID);
    const strong = !forLink;
    const url = `https://plex.tv/api/v2/pins${strong ? '?strong=true' : ''}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'X-Plex-Product': 'Drovie',
        'X-Plex-Client-Identifier': clientIdentifier
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to create PIN: ${response.status}`);
    }

    const data = await response.json() as { id: number; code: string; expiresAt: string };
    const pollSecret = registerPin(String(data.id), clientIdentifier, v2);

    res.set('Cache-Control', 'no-store');
    res.json({
      id: data.id,
      code: data.code,
      expiresAt: data.expiresAt,
      ...(v2 ? { clientIdentifier, pollSecret } : {})
    });
  } catch (error) {
    logger.error('Error creating Plex PIN:', error);
    res.status(500).json({ error: 'Failed to create authentication PIN' });
  }
});

/**
 * Static HTML "you're signed in" page used as the `forwardUrl` target for
 * native clients (e.g. PlexDrop iOS) running the OAuth flow inside an
 * `ASWebAuthenticationSession`. The native app polls `/plex/pin/:pinId` in
 * the background and dismisses the sheet itself; this page just avoids
 * flashing the SPA login screen during the brief moment Plex's redirect
 * lands before the sheet closes.
 */
router.get('/plex/oauth-callback', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="dark">
  <title>Signed in</title>
  <style>
    :root { color-scheme: dark; }
    html, body { height: 100%; margin: 0; }
    body {
      background: #0b0b0d;
      color: #f5f5f7;
      font: 17px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
      display: flex; align-items: center; justify-content: center;
      padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
      -webkit-font-smoothing: antialiased;
    }
    .card { text-align: center; max-width: 320px; padding: 24px; }
    .check {
      width: 64px; height: 64px; margin: 0 auto 20px;
      border-radius: 50%;
      background: #e5a00d;
      display: flex; align-items: center; justify-content: center;
    }
    .check svg { width: 32px; height: 32px; }
    h1 { font-size: 22px; font-weight: 600; margin: 0 0 8px; letter-spacing: -0.01em; }
    p { margin: 0; color: rgba(245,245,247,0.6); font-size: 15px; line-height: 1.4; }
  </style>
</head>
<body>
  <main class="card">
    <div class="check" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="#0b0b0d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="4 12.5 10 18.5 20 6.5"></polyline>
      </svg>
    </div>
    <h1>Signed in</h1>
    <p>You can return to the app.</p>
  </main>
</body>
</html>`);
});

/**
 * Check the status of a Plex OAuth PIN
 */
router.get('/plex/pin/:pinId', async (req, res) => {
  try {
    const { pinId } = req.params;
    res.set('Cache-Control', 'no-store');

    // Only PINs this server issued, and for a v2 PIN only the caller holding
    // its poll secret (PLX-400). Everything else gets the same 404, so the
    // endpoint can't be used to probe which PIN ids exist.
    const clientIdentifier = /^\d{1,20}$/.test(pinId)
      ? authorizePoll(pinId, req.get('X-Drovie-Pin-Secret') || undefined)
      : null;
    if (!clientIdentifier) {
      return res.status(404).json({ error: 'Unknown or expired sign-in. Start again.' });
    }

    const response = await fetch(`https://plex.tv/api/v2/pins/${pinId}`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'X-Plex-Client-Identifier': clientIdentifier
      }
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unable to read error');
      logger.error(`Plex PIN check failed: ${response.status}`, errorText);
      throw new Error(`Failed to check PIN: ${response.status}`);
    }

    const data = await response.json() as { id: number; authToken?: string };

    // If PIN has been claimed, return the auth token
    if (data.authToken) {
      logger.info(`PIN ${pinId} claimed, completing OAuth login`);
      res.json({
        authToken: data.authToken,
        claimed: true
      });
    } else {
      logger.debug(`PIN ${pinId} not yet claimed`);
      res.json({
        claimed: false
      });
    }
  } catch (error) {
    logger.error('Error checking Plex PIN:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error('PIN check error details:', errorMessage);
    res.status(500).json({ error: 'Failed to check PIN status' });
  }
});

/**
 * Complete OAuth login using a Plex auth token
 */
router.post('/plex/oauth-login', async (req, res) => {
  try {
    const { authToken, rememberMe, setupCode } = req.body;

    if (!authToken) {
      logger.error('OAuth login failed: No auth token provided');
      return res.status(400).json({ error: 'Auth token is required' });
    }

    logger.debug('OAuth login: Fetching user info from Plex');

    // Get user info from Plex using the auth token
    const userResponse = await fetch('https://plex.tv/api/v2/user', {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'X-Plex-Token': authToken,
        'X-Plex-Client-Identifier': process.env.PLEX_CLIENT_IDENTIFIER || 'plex-request-app'
      }
    });

    if (!userResponse.ok) {
      const errorText = await userResponse.text().catch(() => 'Unable to read error');
      logger.error(`OAuth login failed: Plex API returned ${userResponse.status}`, errorText);
      throw new Error(`Failed to get user info: ${userResponse.status}`);
    }

    const userData = await userResponse.json() as {
      id: number;
      uuid: string;
      username?: string;
      title?: string;
      email: string;
      thumb?: string;
    };
    logger.debug('OAuth login: User info received:', {
      id: userData.id,
      email: userData.email,
      username: userData.username
    });

    // Extract user information
    const plexUser = {
      id: userData.id,
      uuid: userData.uuid,
      username: userData.username || userData.email.split('@')[0],
      title: userData.title || userData.username || userData.email.split('@')[0],
      email: userData.email,
      thumb: userData.thumb
    };

    // Owner: PLEX_SERVER_OWNER_* override, the recorded owner, or the first
    // sign-in on a fresh install (the setup-wizard claim).
    const { isOwner: isServerOwner, claimed, setupCodeProblem } = await resolveServerOwner(plexUser, { setupCode });
    if (setupCodeProblem) {
      return res.status(403).json(setupCodeRefusal(setupCodeProblem));
    }
    if (claimed) {
      logger.info(`${plexUser.username} claimed this install as its owner`);
    }

    // Check server authorization. The owner always has access to their own
    // server, and before the wizard picks one there is nothing to check.
    if (!isServerOwner) try {
      const isAuthorized = await plexAuthService.isUserAuthorizedOnServer({
        plexId: plexUser.id,
        username: plexUser.username,
        email: plexUser.email,
        title: plexUser.title,
        loginUsername: plexUser.username
      });

      if (!isAuthorized) {
        logger.info(`Access denied for user ${plexUser.username} (${plexUser.email}) - not authorized on Plex server`);
        return res.status(403).json({
          error: 'Access denied. You do not have access to this Plex server. Please contact the server owner to request access.'
        });
      }

      logger.info(`Server authorization passed: ${plexUser.username} (${plexUser.email})`);
    } catch (error) {
      logger.error('Server authorization check failed:', error);
      return res.status(500).json({
        error: 'Unable to verify server access. Please try again later.'
      });
    }

    // For non-owner users, try to get their server-scoped token
    // This token has permission to transcode and update timeline on the local server
    let serverScopedToken = authToken;
    if (!isServerOwner) {
      const sharedToken = await plexAuthService.getSharedUserServerToken(plexUser.id);
      if (sharedToken) {
        serverScopedToken = sharedToken;
        logger.info(`Using server-scoped token for user ${plexUser.username}`);
      } else {
        logger.warn(`No server-scoped token found for ${plexUser.username}, using OAuth token`);
      }
    }

    // Use AuthService to handle user upsert with the server-scoped token
    let dbUser = await authService.upsertUserWithToken(plexUser, serverScopedToken, isServerOwner);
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
      login_method: 'plex_oauth',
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
    logger.error('OAuth login error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error('OAuth login error details:', {
      message: errorMessage,
      stack: error instanceof Error ? error.stack : undefined
    });
    res.status(500).json({ error: 'Failed to complete OAuth login. Check server logs for details.' });
  }
});

export { router as oauthAuthRouter };
