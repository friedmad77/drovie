// User Notification Preferences API Routes
// Handles user-specific notification preferences (not admin settings)

import express from 'express';
import { requireAuth, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { pool } from '../../../shared/database/db';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('UserPreferences');
const router = express.Router();

// The full preferences shape returned by GET. PUT accepts a Partial of this
// (per docs/API.md) — every field is optional on the wire, and SQL COALESCE
// in the UPSERT preserves any field the client omits. This lets older clients
// add new preference keys without race-clobbering a user's opt-out.
interface UserNotificationPreferences {
  // Push notification preferences
  notify_on_my_requests: boolean;
  notify_on_movie_available: boolean;  // Legacy - kept for backward compatibility
  notify_on_media_available: boolean;  // Unified: covers both movies and TV shows
  notify_on_new_requests: boolean;
  notify_on_torrent_available: boolean;
  notify_on_taste_profile_updated?: boolean;
  notify_on_admin_health?: boolean;    // Admin-only: health check broke/recovered
  // Email notification preferences
  email_on_my_requests: boolean;
  email_on_movie_available: boolean;   // Legacy - kept for backward compatibility
  email_on_media_available: boolean;   // Unified: covers both movies and TV shows
  email_on_new_requests: boolean;
  email_on_torrent_available: boolean;
  // Newsletter preference
  email_newsletter: boolean;           // Weekly newsletter subscription
}

// Get user notification preferences
router.get('/notification-preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    
    logger.info(`📍 GET /api/user/notification-preferences - User: ${user.username} (${user.id})`);
    
    // Get or create user preferences
    const result = await pool.query(`
      SELECT
        notify_on_my_requests,
        notify_on_movie_available,
        COALESCE(notify_on_media_available, notify_on_movie_available, true) as notify_on_media_available,
        notify_on_new_requests,
        notify_on_torrent_available,
        COALESCE(notify_on_taste_profile_updated, true) as notify_on_taste_profile_updated,
        COALESCE(notify_on_admin_health, true) as notify_on_admin_health,
        email_on_my_requests,
        email_on_movie_available,
        COALESCE(email_on_media_available, email_on_movie_available, true) as email_on_media_available,
        email_on_new_requests,
        email_on_torrent_available,
        COALESCE(email_newsletter, true) as email_newsletter
      FROM user_notification_preferences
      WHERE user_id = $1 AND username = $2
    `, [user.id, user.username]);

    if (result.rows.length === 0) {
      // Create default preferences for new user
      await pool.query(`
        INSERT INTO user_notification_preferences (
          user_id, username,
          notify_on_my_requests, notify_on_movie_available, notify_on_media_available, notify_on_new_requests, notify_on_torrent_available,
          notify_on_taste_profile_updated, notify_on_admin_health,
          email_on_my_requests, email_on_movie_available, email_on_media_available, email_on_new_requests, email_on_torrent_available,
          email_newsletter
        )
        VALUES ($1, $2, true, true, true, false, true, true, true, true, true, true, false, true, true)
        ON CONFLICT (user_id, username) DO NOTHING
      `, [user.id, user.username]);

      // Return default preferences
      res.json({
        notify_on_my_requests: true,
        notify_on_movie_available: true,
        notify_on_media_available: true,
        notify_on_new_requests: false,
        notify_on_torrent_available: true,
        notify_on_taste_profile_updated: true,
        notify_on_admin_health: true,
        email_on_my_requests: true,
        email_on_movie_available: true,
        email_on_media_available: true,
        email_on_new_requests: false,
        email_on_torrent_available: true,
        email_newsletter: true
      });
    } else {
      res.json(result.rows[0]);
    }
  } catch (error) {
    logger.error('❌ Error fetching user notification preferences:', error);
    res.status(500).json({ error: 'Failed to fetch notification preferences' });
  }
});

// Update user notification preferences
router.put('/notification-preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const preferences: UserNotificationPreferences = req.body ?? {};

  // Log inbound BEFORE validation so a 400 still leaves a trace. Pass the
  // raw body as the second arg so it becomes Sentry breadcrumb data (see
  // logger.ts:246) — keeps post-PUT crashes triagable without re-noising
  // stdout. stdout shape is one line keyed by username/id; the body lives
  // in breadcrumbs.
  const sentKeys = Object.keys(preferences);
  logger.info(
    `📍 PUT /api/user/notification-preferences user=${user.username}(${user.id}) keys=[${sentKeys.join(',')}]`,
    preferences,
  );

  try {
    // Partial PUT semantics per docs/API.md: any field the client omits is
    // preserved via SQL COALESCE in the UPSERT below. Only validate that
    // fields the client DID send are booleans — never demand a field's
    // presence, or older clients that don't know about a newer key would
    // be unable to toggle anything else without clobbering it.
    const allBooleanFields: (keyof UserNotificationPreferences)[] = [
      'notify_on_my_requests', 'notify_on_movie_available', 'notify_on_media_available',
      'notify_on_new_requests', 'notify_on_torrent_available', 'notify_on_taste_profile_updated',
      'notify_on_admin_health',
      'email_on_my_requests', 'email_on_movie_available', 'email_on_media_available',
      'email_on_new_requests', 'email_on_torrent_available', 'email_newsletter',
    ];
    for (const field of allBooleanFields) {
      const value = preferences[field];
      if (value !== undefined && typeof value !== 'boolean') {
        return res.status(400).json({ error: `Invalid preference value for ${field}` });
      }
    }

    // Sync the legacy movie_available aliases with media_available when EITHER
    // is being changed in this PUT, so legacy push-target lookups keep
    // matching the unified flag. When neither is set, leave both columns
    // unchanged via COALESCE.
    const notify_on_movie_available =
      preferences.notify_on_movie_available ?? preferences.notify_on_media_available ?? null;
    const email_on_movie_available =
      preferences.email_on_movie_available ?? preferences.email_on_media_available ?? null;
    // Every field is now nullable on the wire; map undefined → null so the
    // parameterized query and COALESCE can do their thing uniformly.
    const v = (field: keyof UserNotificationPreferences) => preferences[field] ?? null;
    // INSERT defaults below apply only on first-row creation. We pick `true`
    // for activity-style notifications (the historical default) and `false`
    // for admin signals (those rows should opt-in explicitly).
    const insertDefault = (field: keyof UserNotificationPreferences, value: boolean | null) => {
      if (value !== null) return value;
      switch (field) {
        case 'notify_on_new_requests':
        case 'notify_on_torrent_available':
          return false;
        default:
          return true;
      }
    };

    // SELECT current + UPSERT in one transaction so the diff we log can't
    // disagree with what got written (concurrent PUTs for the same user
    // would otherwise see a stale snapshot and log a misleading diff). The
    // SELECT uses the same COALESCEs as the GET handler so legacy-NULL
    // columns (e.g. notify_on_taste_profile_updated on pre-migration-178
    // rows) don't show up as spurious `∅→true` changes when the client
    // round-trips the GET-visible value back.
    const client = await pool.connect();
    let currentRow: Partial<UserNotificationPreferences> | undefined;
    try {
      await client.query('BEGIN');

      const currentRes = await client.query(`
        SELECT
          notify_on_my_requests,
          notify_on_movie_available,
          COALESCE(notify_on_media_available, notify_on_movie_available, true) AS notify_on_media_available,
          notify_on_new_requests,
          notify_on_torrent_available,
          COALESCE(notify_on_taste_profile_updated, true) AS notify_on_taste_profile_updated,
          COALESCE(notify_on_admin_health, true) AS notify_on_admin_health,
          email_on_my_requests,
          email_on_movie_available,
          COALESCE(email_on_media_available, email_on_movie_available, true) AS email_on_media_available,
          email_on_new_requests,
          email_on_torrent_available,
          COALESCE(email_newsletter, true) AS email_newsletter
        FROM user_notification_preferences
        WHERE user_id = $1 AND username = $2
        FOR UPDATE
      `, [user.id, user.username]);
      currentRow = currentRes.rows[0];

      await client.query(`
        INSERT INTO user_notification_preferences (
          user_id, username,
          notify_on_my_requests, notify_on_movie_available, notify_on_media_available, notify_on_new_requests, notify_on_torrent_available,
          notify_on_taste_profile_updated,
          email_on_my_requests, email_on_movie_available, email_on_media_available, email_on_new_requests, email_on_torrent_available,
          email_newsletter,
          notify_on_admin_health,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, CURRENT_TIMESTAMP)
        ON CONFLICT (user_id, username)
        DO UPDATE SET
          notify_on_my_requests        = COALESCE($3,  user_notification_preferences.notify_on_my_requests),
          notify_on_movie_available    = COALESCE($4,  user_notification_preferences.notify_on_movie_available),
          notify_on_media_available    = COALESCE($5,  user_notification_preferences.notify_on_media_available),
          notify_on_new_requests       = COALESCE($6,  user_notification_preferences.notify_on_new_requests),
          notify_on_torrent_available  = COALESCE($7,  user_notification_preferences.notify_on_torrent_available),
          notify_on_taste_profile_updated = COALESCE($8, user_notification_preferences.notify_on_taste_profile_updated),
          email_on_my_requests         = COALESCE($9,  user_notification_preferences.email_on_my_requests),
          email_on_movie_available     = COALESCE($10, user_notification_preferences.email_on_movie_available),
          email_on_media_available     = COALESCE($11, user_notification_preferences.email_on_media_available),
          email_on_new_requests        = COALESCE($12, user_notification_preferences.email_on_new_requests),
          email_on_torrent_available   = COALESCE($13, user_notification_preferences.email_on_torrent_available),
          email_newsletter             = COALESCE($14, user_notification_preferences.email_newsletter),
          notify_on_admin_health       = COALESCE($15, user_notification_preferences.notify_on_admin_health),
          updated_at = CURRENT_TIMESTAMP
      `, [
        user.id,
        user.username,
        insertDefault('notify_on_my_requests',          v('notify_on_my_requests')),
        insertDefault('notify_on_movie_available',      notify_on_movie_available),
        insertDefault('notify_on_media_available',      v('notify_on_media_available')),
        insertDefault('notify_on_new_requests',         v('notify_on_new_requests')),
        insertDefault('notify_on_torrent_available',    v('notify_on_torrent_available')),
        insertDefault('notify_on_taste_profile_updated', v('notify_on_taste_profile_updated')),
        insertDefault('email_on_my_requests',           v('email_on_my_requests')),
        insertDefault('email_on_movie_available',       email_on_movie_available),
        insertDefault('email_on_media_available',       v('email_on_media_available')),
        insertDefault('email_on_new_requests',          v('email_on_new_requests')),
        insertDefault('email_on_torrent_available',     v('email_on_torrent_available')),
        insertDefault('email_newsletter',               v('email_newsletter')),
        insertDefault('notify_on_admin_health',         v('notify_on_admin_health')),
      ]);

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    // Audit log AFTER the commit. Include the effective values written for
    // the legacy *_movie_available aliases so the diff reflects every
    // column actually mutated, not just the ones the client named.
    const effective: Partial<Record<keyof UserNotificationPreferences, boolean>> = { ...preferences };
    if (notify_on_movie_available !== null) effective.notify_on_movie_available = notify_on_movie_available;
    if (email_on_movie_available !== null) effective.email_on_movie_available = email_on_movie_available;

    if (!currentRow) {
      // Brand-new row: log the values we just inserted so the audit trail
      // has the initial state. "Defaults applied" was misleading — the
      // UPSERT writes the client's values, falling back to insertDefault
      // only for fields the client omitted.
      const created = allBooleanFields
        .map((f) => `${f}=${insertDefault(f, f === 'notify_on_movie_available' ? notify_on_movie_available : f === 'email_on_movie_available' ? email_on_movie_available : v(f))}`)
        .join(' ');
      logger.info(`✅ PUT /notification-preferences user=${user.username}(${user.id}) — created with ${created}`);
    } else {
      const diff: Record<string, string> = {};
      for (const field of allBooleanFields) {
        const next = effective[field];
        if (next === undefined || next === null) continue;
        const prev = currentRow[field];
        if (prev !== next) diff[field] = `${prev ?? '∅'}→${next}`;
      }
      if (Object.keys(diff).length === 0) {
        logger.info(`✅ PUT /notification-preferences user=${user.username}(${user.id}) — no-op`);
      } else {
        const summary = Object.entries(diff).map(([k, val]) => `${k}=${val}`).join(' ');
        logger.info(`✅ PUT /notification-preferences user=${user.username}(${user.id}) ${summary}`, diff);
      }
    }

    res.json({ success: true });

  } catch (error) {
    logger.error('❌ Error updating user notification preferences:', error);
    res.status(500).json({ error: 'Failed to update notification preferences' });
  }
});

export default router;
