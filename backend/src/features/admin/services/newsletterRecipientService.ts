/**
 * Newsletter Recipient Service
 *
 * Manages newsletter recipients by syncing Plex server users to a local table.
 * Handles subscription status and app user tracking for dynamic promo content.
 */

import crypto from 'crypto';
import { pool } from '../../../shared/database/db';
import plexAuthService from '../../plex/services/plexAuthService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('NewsletterRecipient');

export interface NewsletterRecipient {
  id: number;
  plex_user_id: string;
  email: string;
  username: string | null;
  display_name: string | null;
  thumb: string | null;
  is_subscribed: boolean;
  unsubscribed_at: Date | null;
  unsubscribe_token: string;
  is_app_user: boolean;
  is_owner: boolean;
  app_user_id: number | null;
  last_seen_at: Date | null;
  last_synced_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface PlexUserData {
  id?: string;
  username?: string;
  name?: string;
  title?: string;
  email?: string;
  thumb?: string;
  isOwner?: boolean;
  lastSeenAt?: string;
}

export interface SyncResult {
  added: number;
  updated: number;
  total: number;
}

class NewsletterRecipientService {
  /**
   * Sync Plex server users to the newsletter recipients table
   * Updates existing recipients and adds new ones
   */
  async syncPlexRecipients(): Promise<SyncResult> {
    logger.info('Starting Plex user sync for newsletter recipients');

    try {
      // Get all Plex server users
      const plexUsersRaw = await plexAuthService.getServerUsers();
      const plexUsers = plexUsersRaw as PlexUserData[];

      if (!plexUsers || plexUsers.length === 0) {
        logger.warn('No Plex users found to sync');
        return { added: 0, updated: 0, total: 0 };
      }

      // Get existing app users for matching
      const appUsersResult = await pool.query(
        'SELECT id, plex_id, username, email FROM users'
      );
      const appUsers = appUsersResult.rows;

      // Get existing newsletter recipients
      const existingRecipientsResult = await pool.query(
        'SELECT plex_user_id FROM newsletter_recipients'
      );
      const existingPlexIds = new Set(
        existingRecipientsResult.rows.map((r) => r.plex_user_id)
      );

      let added = 0;
      let updated = 0;

      for (const plexUser of plexUsers) {
        // Generate a stable plex_user_id - use actual ID if available, otherwise use 'server-owner' for owner
        const plexUserId = plexUser.id?.toString() || (plexUser.isOwner ? 'server-owner' : null);

        if (!plexUserId) {
          logger.debug(`Skipping Plex user - no ID available`);
          continue;
        }

        // Try to get email from Plex data first, then fall back to app user data
        let userEmail = plexUser.email;

        // If no email from Plex, check if this user exists in our app (they may have logged in before)
        if (!userEmail) {
          const matchingAppUser = appUsers.find(
            (u) => u.plex_id === plexUserId || u.plex_id === plexUser.id?.toString()
          );
          if (matchingAppUser?.email) {
            userEmail = matchingAppUser.email;
            logger.debug(`Using app email for Plex user ${plexUserId}: ${userEmail}`);
          }
        }

        // Skip users we can't email
        if (!userEmail) {
          logger.debug(`Skipping Plex user ${plexUserId} (${plexUser.username || plexUser.name || 'unknown'}) - no email available`);
          continue;
        }

        // Find matching app user if any (re-check with email now that we have it)
        const appUser = appUsers.find(
          (u) => u.plex_id === plexUserId || u.email === userEmail
        );

        const username = plexUser.username || plexUser.name || `user_${plexUserId}`;
        const displayName = plexUser.title || plexUser.name || username;

        const isOwner = !!plexUser.isOwner;

        // Parse lastSeenAt if present (ISO 8601 string from Plex API)
        const lastSeenAt = plexUser.lastSeenAt ? new Date(plexUser.lastSeenAt) : null;

        if (existingPlexIds.has(plexUserId)) {
          // Update existing recipient
          // CRITICAL: Preserve is_subscribed and unsubscribed_at to not overwrite user's subscription choice
          await pool.query(
            `UPDATE newsletter_recipients
             SET email = $1,
                 username = $2,
                 display_name = $3,
                 thumb = $4,
                 is_app_user = $5,
                 app_user_id = $6,
                 is_owner = $7,
                 last_seen_at = $8,
                 last_synced_at = CURRENT_TIMESTAMP
             WHERE plex_user_id = $9`,
            [
              userEmail,
              username,
              displayName,
              plexUser.thumb || null,
              !!appUser,
              appUser?.id || null,
              isOwner,
              lastSeenAt,
              plexUserId,
            ]
          );
          updated++;
        } else {
          // Insert new recipient
          // Server owner is unsubscribed by default (they manage the server)
          // unsubscribe_token is auto-generated by database trigger
          await pool.query(
            `INSERT INTO newsletter_recipients
             (plex_user_id, email, username, display_name, thumb, is_app_user, app_user_id, is_owner, is_subscribed, last_seen_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              plexUserId,
              userEmail,
              username,
              displayName,
              plexUser.thumb || null,
              !!appUser,
              appUser?.id || null,
              isOwner,
              !isOwner, // Owner is unsubscribed by default
              lastSeenAt,
            ]
          );
          added++;
        }
      }

      // Clean up orphaned 'server-owner' fallback entry if we now have a real owner with an actual ID
      // This handles the case where 'server-owner' was created before we had the plex.tv API
      const realOwner = plexUsers.find((u) => u.isOwner && u.id);
      if (realOwner) {
        const realOwnerId = realOwner.id!.toString();
        // Check if there's an orphaned 'server-owner' entry that's different from the real owner
        if (realOwnerId !== 'server-owner') {
          const deleteResult = await pool.query(
            `DELETE FROM newsletter_recipients WHERE plex_user_id = 'server-owner'`
          );
          if (deleteResult.rowCount && deleteResult.rowCount > 0) {
            logger.info(`Removed orphaned 'server-owner' fallback entry (real owner ID: ${realOwnerId})`);
          }
        }
      }

      logger.info(
        `Plex user sync complete: ${added} added, ${updated} updated, ${plexUsers.length} total`
      );

      return { added, updated, total: plexUsers.length };
    } catch (error) {
      logger.error('Error syncing Plex users for newsletter:', error);
      throw error;
    }
  }

  /**
   * Get all subscribed newsletter recipients
   */
  async getSubscribedRecipients(): Promise<NewsletterRecipient[]> {
    try {
      const result = await pool.query(
        `SELECT * FROM newsletter_recipients
         WHERE is_subscribed = true
         ORDER BY display_name ASC`
      );
      return result.rows;
    } catch (error) {
      logger.error('Error getting subscribed recipients:', error);
      throw error;
    }
  }

  /**
   * Get all newsletter recipients (for admin management)
   */
  async getAllRecipients(): Promise<NewsletterRecipient[]> {
    try {
      const result = await pool.query(
        `SELECT * FROM newsletter_recipients
         ORDER BY display_name ASC`
      );
      return result.rows;
    } catch (error) {
      logger.error('Error getting all recipients:', error);
      throw error;
    }
  }

  /**
   * Get a single recipient by ID
   */
  async getRecipientById(id: number): Promise<NewsletterRecipient | null> {
    try {
      const result = await pool.query(
        'SELECT * FROM newsletter_recipients WHERE id = $1',
        [id]
      );
      return result.rows[0] || null;
    } catch (error) {
      logger.error('Error getting recipient by ID:', error);
      throw error;
    }
  }

  /**
   * Update subscription status for a recipient (admin action)
   * Note: Does NOT set unsubscribed_at - that's only for user self-unsubscribe via token
   */
  async updateSubscriptionStatus(
    id: number,
    isSubscribed: boolean
  ): Promise<NewsletterRecipient | null> {
    try {
      const result = await pool.query(
        `UPDATE newsletter_recipients
         SET is_subscribed = $1
         WHERE id = $2
         RETURNING *`,
        [isSubscribed, id]
      );
      return result.rows[0] || null;
    } catch (error) {
      logger.error('Error updating subscription status:', error);
      throw error;
    }
  }

  /**
   * Batch update subscription status for multiple recipients (admin action)
   * Note: Does NOT set unsubscribed_at - that's only for user self-unsubscribe via token
   */
  async batchUpdateSubscriptionStatus(
    ids: number[],
    isSubscribed: boolean
  ): Promise<number> {
    try {
      const result = await pool.query(
        `UPDATE newsletter_recipients
         SET is_subscribed = $1
         WHERE id = ANY($2)`,
        [isSubscribed, ids]
      );
      return result.rowCount || 0;
    } catch (error) {
      logger.error('Error batch updating subscription status:', error);
      throw error;
    }
  }

  /**
   * Get the count of pending requests for an app user
   * Used for dynamic promo content in newsletters
   */
  async getPendingRequestCount(appUserId: number): Promise<number> {
    try {
      const result = await pool.query(
        `SELECT COUNT(*) as count FROM requests
         WHERE user_id = $1 AND status IN ('pending', 'wanted', 'approved')`,
        [appUserId]
      );
      return parseInt(result.rows[0]?.count || '0', 10);
    } catch (error) {
      logger.error('Error getting pending request count:', error);
      return 0;
    }
  }

  /**
   * Get recipient count summary
   */
  async getRecipientStats(): Promise<{
    total: number;
    subscribed: number;
    unsubscribed: number;
    appUsers: number;
  }> {
    try {
      const result = await pool.query(`
        SELECT
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE is_subscribed = true) as subscribed,
          COUNT(*) FILTER (WHERE is_subscribed = false) as unsubscribed,
          COUNT(*) FILTER (WHERE is_app_user = true) as app_users
        FROM newsletter_recipients
      `);
      const row = result.rows[0];
      return {
        total: parseInt(row.total || '0', 10),
        subscribed: parseInt(row.subscribed || '0', 10),
        unsubscribed: parseInt(row.unsubscribed || '0', 10),
        appUsers: parseInt(row.app_users || '0', 10),
      };
    } catch (error) {
      logger.error('Error getting recipient stats:', error);
      throw error;
    }
  }

  /**
   * Get recipient by unsubscribe token
   * Used for anonymous unsubscribe functionality
   */
  async getRecipientByToken(token: string): Promise<NewsletterRecipient | null> {
    try {
      const result = await pool.query(
        'SELECT * FROM newsletter_recipients WHERE unsubscribe_token = $1',
        [token]
      );
      return result.rows[0] || null;
    } catch (error) {
      logger.error('Error getting recipient by token:', error);
      throw error;
    }
  }

  /**
   * Unsubscribe via token (for anonymous access)
   * Sets is_subscribed=false AND unsubscribed_at=NOW()
   * Returns true if successful, false if token not found or already unsubscribed
   */
  async unsubscribeByToken(token: string): Promise<boolean> {
    try {
      const result = await pool.query(
        `UPDATE newsletter_recipients
         SET is_subscribed = false,
             unsubscribed_at = CURRENT_TIMESTAMP
         WHERE unsubscribe_token = $1
         AND is_subscribed = true
         RETURNING *`,
        [token]
      );

      if (result.rows.length > 0) {
        const recipient = result.rows[0];
        logger.info(`User unsubscribed via token: ${recipient.email}`);
        return true;
      }

      // Check if already unsubscribed
      const existsResult = await pool.query(
        'SELECT id, is_subscribed FROM newsletter_recipients WHERE unsubscribe_token = $1',
        [token]
      );

      if (existsResult.rows.length > 0 && !existsResult.rows[0].is_subscribed) {
        logger.debug('User already unsubscribed');
        return true; // Already unsubscribed counts as success
      }

      return false; // Token not found
    } catch (error) {
      logger.error('Error unsubscribing by token:', error);
      throw error;
    }
  }

  /**
   * Generate a cryptographically secure unsubscribe token
   * Used when generating tokens manually (database trigger handles new inserts)
   */
  generateUnsubscribeToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }
}

export default new NewsletterRecipientService();
