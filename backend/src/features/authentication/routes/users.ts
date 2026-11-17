import express, { Response } from 'express';
import { pool } from '../../../shared/database/db';
import plexAuthService from '../../plex/services/plexAuthService';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import { getRequestLimitStatus } from '../../acquisition/requestLimits';
import { forgetViewerCap, getViewerCap, isRatingCap, RATING_CAPS } from '../../parental';

const logger = createServiceLogger('Users');

interface PlexUser {
  id: string;
  username?: string;
  name?: string;
  title?: string;
  email?: string;
  thumb?: string;
  admin?: boolean;
  guest?: boolean;
  restricted?: boolean;
}

interface PlexProfile {
  title?: string;
  friendlyName?: string;
  email?: string;
  thumb?: string;
}

interface AppUser {
  id: string;
  plex_id: string;
  username: string;
  title?: string;
  email?: string;
  thumb?: string;
  is_admin: boolean;
  auto_approve_movies?: boolean;
  auto_approve_tv?: boolean;
  request_limit_movies?: number | null;
  request_limit_tv?: number | null;
  max_content_rating?: string | null;
  plex_token?: string;
}

const router = express.Router();

// Get all Plex server users
router.get('/plex-users', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const plexUsersRaw = await plexAuthService.getServerUsers();
    const plexUsers = plexUsersRaw as PlexUser[];
    logger.info(`Fetched ${plexUsers.length} users from Plex server`);
    
    if (!plexUsers) {
      return res.status(503).json({ error: 'Unable to fetch Plex server users' });
    }

    // Get current app users to merge data
    const appUsersResult = await pool.query('SELECT id, plex_id, username, email, is_admin, auto_approve_movies, auto_approve_tv, plex_token FROM users');
    const appUsers = appUsersResult.rows;

    // Merge Plex users with app user data and enrich with personal tokens
    const mergedUsers = await Promise.all(plexUsers.map(async (plexUser: PlexUser) => {
      const appUser = appUsers.find((user: AppUser) => user.plex_id === plexUser.id);
      let merged = {
        id: plexUser.id,
        username: plexUser.username || plexUser.name || `user_${plexUser.id}`,
        title: plexUser.title || plexUser.name || `User ${plexUser.id}`,
        name: plexUser.name, // Full name field
        email: plexUser.email,
        thumb: plexUser.thumb,
        admin: plexUser.admin || false,
        guest: plexUser.guest || false,
        restricted: plexUser.restricted || false,
        isAppUser: !!appUser,
        isAppAdmin: appUser?.is_admin || false,
        appUserId: appUser?.id ?? null,
        autoApproveMovies: appUser?.auto_approve_movies === true,
        autoApproveTv: appUser?.auto_approve_tv === true,
      };

      // If user is in app and has personal token, try to get rich profile data
      if (appUser && appUser.plex_token) {
        try {
          const plexProfile = await plexAuthService.validateUserToken(appUser.plex_token);
          if (plexProfile) {
            const profile = plexProfile as PlexProfile;
            logger.info(`Found rich profile for user ${plexUser.id}`);
            merged = {
              ...merged,
              name: profile.friendlyName || profile.title || merged.name,
              title: profile.title || profile.friendlyName || merged.title,
              email: profile.email || merged.email,
              thumb: profile.thumb || merged.thumb
            };
          }
        } catch {
          logger.info(`Could not get enriched profile for user ${plexUser.id}`);
        }
      }

      return merged;
    }));

    // Filter out empty/system accounts
    const filteredUsers = mergedUsers.filter(user => user.username && Number(user.id) > 0);

    res.json(filteredUsers);
  } catch (error) {
    logger.error('Error fetching Plex users:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get all app users
router.get('/', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await pool.query(
      'SELECT id, plex_id, username, title, email, thumb, is_admin, auto_approve_movies, auto_approve_tv, request_limit_movies, request_limit_tv, max_content_rating, last_login, created_at, plex_token FROM users ORDER BY created_at DESC'
    );
    
    // Enrich users with personal token data if available
    const enrichedUsers = await Promise.all(result.rows.map(async (user) => {
      let enrichedUser = { ...user };
      
      // Remove plex_token from response (don't expose it)
      delete enrichedUser.plex_token;
      
      // If user has personal token, get rich profile data
      if (user.plex_token) {
        try {
          const plexProfile = await plexAuthService.validateUserToken(user.plex_token);
          if (plexProfile) {
            const profile = plexProfile as PlexProfile;
            enrichedUser = {
              ...enrichedUser,
              title: profile.title || profile.friendlyName || user.title,
              email: profile.email || user.email,
              thumb: profile.thumb || user.thumb
            };
          }
        } catch {
          // Profile enrichment failed, using existing data
        }
      }
      
      return enrichedUser;
    }));
    
    res.json(enrichedUsers);
  } catch (error) {
    logger.error('Error fetching users:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update user admin status
router.patch('/:userId/admin', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.params;
    const { isAdmin } = req.body;

    if (typeof isAdmin !== 'boolean') {
      return res.status(400).json({ error: 'isAdmin must be a boolean' });
    }

    const result = await pool.query(
      'UPDATE users SET is_admin = $1 WHERE id = $2 RETURNING id, username, is_admin',
      [isAdmin, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      message: `User ${result.rows[0].username} ${isAdmin ? 'promoted to' : 'removed from'} admin`,
      user: result.rows[0]
    });
  } catch (error) {
    logger.error('Error updating user admin status:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PATCH /api/users/:userId/auto-approve (admin only)
 *
 * Body: `{ movies?: boolean, tv?: boolean }`. With Radarr or Sonarr as
 * "Download with", an auto-approved user's requests go straight to them
 * instead of waiting for an admin. Admins are always auto-approved.
 */
router.patch('/:userId/auto-approve', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.params;
    const { movies, tv } = req.body ?? {};
    if ((movies !== undefined && typeof movies !== 'boolean') || (tv !== undefined && typeof tv !== 'boolean')) {
      return res.status(400).json({ error: 'movies and tv must be booleans' });
    }
    if (movies === undefined && tv === undefined) {
      return res.status(400).json({ error: 'Send movies, tv or both' });
    }

    const result = await pool.query(
      `UPDATE users
          SET auto_approve_movies = COALESCE($1, auto_approve_movies),
              auto_approve_tv = COALESCE($2, auto_approve_tv)
        WHERE id = $3
        RETURNING id, username, is_admin, auto_approve_movies, auto_approve_tv`,
      [movies ?? null, tv ?? null, userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ user: result.rows[0] });
  } catch (error) {
    logger.error('Error updating auto-approve:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/users/me/request-limits
 *
 * Where the signed-in person stands against their weekly request limits
 * (PLX-291): `{ movie: RequestLimitStatus, tv: RequestLimitStatus }`. A
 * `limit` of null means no limit (and `exempt` is true for admins).
 */
router.get('/me/request-limits', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const [movie, tv] = await Promise.all([
      getRequestLimitStatus(userId, 'movie'),
      getRequestLimitStatus(userId, 'tv'),
    ]);
    const maxContentRating = await getViewerCap(userId).catch(() => null);
    res.json({ movie, tv, maxContentRating });
  } catch (error) {
    logger.error('Error reading request limits:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/** A per-person limit from a request body: null clears it, otherwise a whole number from 0. */
function parseLimitOverride(value: unknown): { ok: true; value: number | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000) {
    return { ok: true, value };
  }
  return { ok: false };
}

/**
 * PATCH /api/users/:userId/request-limits (admin only)
 *
 * Body: `{ movies?: number | null, tv?: number | null }`. A number overrides
 * the weekly default for this person (0 = no limit); null goes back to the
 * default. Movies count requests, TV counts seasons. Admins are never limited.
 */
router.patch('/:userId/request-limits', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.params;
    const body = req.body ?? {};
    const sets: string[] = [];
    const params: Array<number | null | string> = [];
    for (const [field, column] of [['movies', 'request_limit_movies'], ['tv', 'request_limit_tv']] as const) {
      if (!(field in body)) continue;
      const parsed = parseLimitOverride(body[field]);
      if (!parsed.ok) {
        return res.status(400).json({ error: `${field} must be a whole number from 0 to 1000, or null for the default` });
      }
      params.push(parsed.value);
      sets.push(`${column} = $${params.length}`);
    }
    if (sets.length === 0) {
      return res.status(400).json({ error: 'Send movies, tv or both' });
    }
    params.push(userId);
    const result = await pool.query(
      `UPDATE users SET ${sets.join(', ')}
        WHERE id = $${params.length}
        RETURNING id, username, is_admin, request_limit_movies, request_limit_tv`,
      params
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({ user: result.rows[0] });
  } catch (error) {
    logger.error('Error updating request limits:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PATCH /api/users/:userId/content-rating (admin only)
 *
 * Body: `{ maxRating: 'G' | 'PG' | 'PG-13' | 'R' | null }`. Makes this a kid
 * account (PLX-291): titles above the cap, and titles with no US rating, are
 * hidden from Discover, search and lists and can't be requested. TV maps
 * across (TV-G, TV-PG, TV-14, TV-MA). null removes the cap. Admins are never
 * capped.
 */
router.patch('/:userId/content-rating', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.params;
    const { maxRating } = req.body ?? {};
    if (maxRating !== null && !isRatingCap(maxRating)) {
      return res.status(400).json({ error: `maxRating must be one of ${RATING_CAPS.join(', ')}, or null for no limit` });
    }
    const result = await pool.query(
      `UPDATE users SET max_content_rating = $1 WHERE id = $2
        RETURNING id, username, is_admin, max_content_rating`,
      [maxRating, userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    forgetViewerCap(userId);
    res.json({ user: result.rows[0] });
  } catch (error) {
    logger.error('Error updating content rating cap:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create app user from Plex user (for users who haven't logged in yet)
router.post('/create-from-plex', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    // The web admin page (and api.createUserFromPlex) send `plexId`; this
    // route used to read only `plexUserId`, so "Grant Access" always failed
    // with 400 "plexUserId is required" (PLX-375). Accept both.
    const { isAdmin = false } = req.body ?? {};
    const rawId = req.body?.plexUserId ?? req.body?.plexId;
    const plexUserId = rawId === undefined || rawId === null ? '' : String(rawId).trim();

    if (!plexUserId) {
      return res.status(400).json({ error: 'plexUserId is required' });
    }

    // Get Plex user details. Ids are compared as strings: the owner and
    // plex.tv/api/users give strings, other sources can give numbers.
    const plexUsersRaw = await plexAuthService.getServerUsers();
    const plexUsers = plexUsersRaw as PlexUser[];
    const plexUser = plexUsers.find((user: PlexUser) => user.id !== undefined && user.id !== null && String(user.id) === plexUserId);

    if (!plexUser) {
      return res.status(404).json({ error: 'Plex user not found' });
    }

    // Check if user already exists
    const existingUserResult = await pool.query('SELECT id FROM users WHERE plex_id = $1', [String(plexUser.id)]);
    if (existingUserResult.rows.length > 0) {
      return res.status(409).json({ error: 'User already exists in app' });
    }

    // Create user with proper type checking
    const insertResult = await pool.query(
      `INSERT INTO users (plex_id, plex_uuid, username, title, email, thumb, is_admin, last_login)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)
       RETURNING id, username, title, email, is_admin`,
      [
        String(plexUser.id),
        `plex-${plexUser.id}`, 
        plexUser.username || plexUser.name || `user_${plexUser.id}`, 
        plexUser.title || plexUser.name || `User ${plexUser.id}`, 
        plexUser.email || null, 
        plexUser.thumb || null, 
        isAdmin
      ]
    );

    res.json({
      message: `User ${plexUser.username || plexUser.name || plexUser.id} created successfully`,
      user: insertResult.rows[0]
    });
  } catch (error) {
    logger.error('Error creating user from Plex:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete user from app
router.delete('/:userId', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId } = req.params;

    // Check if user exists
    const userResult = await pool.query('SELECT id, username FROM users WHERE id = $1', [userId]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];

    // Delete the user
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);

    res.json({
      message: `User ${user.username} removed from app successfully`
    });
  } catch (error) {
    logger.error('Error removing user:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export { router as usersRouter };
