// Backend Push Notification Service
// Handles VAPID keys, subscription management, and sending push notifications

import webpush from 'web-push';
import type { PlexMismatch } from './plexMismatch';
import { pool } from '../../../shared/database/db';
import { isNotificationEventEnabled, type NotificationEvent } from '../../admin/services/notificationEventSettings';
import settingsService from '../../admin/services/settingsService';
import auditLogService from '../../admin/services/auditLogService';
import { createServiceLogger } from '../../../utils/logger';
import apnsService from './apnsService';
import notificationLogService from '../../notifications/services/notificationLogService';
import { posterUrl as buildPosterUrl } from '../../../shared/tmdb/imageUrls';
import { toAppUrl } from '../../../shared/utils/basePath';

const logger = createServiceLogger('PushNotification');

/** How long after telling a user a request is available we refuse to tell them
 * again. Sized well above the scheduler's interval (60 min default) so a
 * detector loop is caught, but short enough that a genuine remove-then-re-add
 * on a later day still notifies. See `wasMediaAvailableRecentlySent`. */
const MEDIA_AVAILABLE_COOLDOWN_HOURS = 24;

/** At most one "taste profile updated" notification per user in this window.
 * The portrait regenerates every 10 taste signals, so rating a run of titles
 * (the Sharpen Your Picks shelf) can rewrite it several times in a few
 * minutes; the user only needs to hear about it once (PLX-358). See
 * `wasTasteProfileUpdatedRecentlySent`. */
const TASTE_PROFILE_UPDATED_COOLDOWN_HOURS = 24;

export interface PushSubscriptionData {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  userId?: number; // User ID (integer)
  username?: string; // Username
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  url?: string;
  requestId?: number | string;
  type: 'request_acknowledgment' | 'admin_new_request' | 'media_available' | 'torrent_available' | 'taste_profile_updated' | 'admin_health' | 'admin_plex_mismatch';
  requireInteraction?: boolean;
  vibrate?: number[];
  silent?: boolean;
  posterUrl?: string;   // NEW: TMDB w500 URL for iOS notification attachments
}

// Media data for unified notification templates
export interface MediaNotificationData {
  mediaTitle: string;
  mediaType: 'movie' | 'tvshow';
  mediaYear?: string;
  mediaId: number;
  requestId: number | string;
  userId: number;
  // TV show specific
  seasonNumber?: number;
  episodeNumbers?: number[];
  episodeDetails?: string; // e.g., "Season 1: Episodes 1, 2, 3"
}

type NotificationActor = {
  id?: number;
  username?: string;
  type?: 'user' | 'admin' | 'system';
};

export type NotificationType =
  | 'notify_on_my_requests'
  | 'notify_on_movie_available'
  | 'notify_on_media_available'
  | 'notify_on_new_requests'
  | 'notify_on_torrent_available'
  | 'notify_on_taste_profile_updated'
  | 'notify_on_admin_health';

class PushNotificationService {
  private vapidKeys: { publicKey: string; privateKey: string } | null = null;
  private initialized = false;
  private warnedTemplateKeys = new Set<string>();

  /**
   * Initialize the push notification service
   */
  /** Browser push keys loaded and web-push configured. */
  isReady(): boolean {
    return this.initialized;
  }

  async initialize(): Promise<void> {
    try {
      // Get or generate VAPID keys
      await this.ensureVapidKeys();
      
      // Configure web-push with VAPID keys and contact info
      if (this.vapidKeys) {
        // Get configurable VAPID subject (what appears in "From" field)
        const vapidSubjectSetting = await settingsService.getSetting('push_vapid_subject');
        let vapidSubject = vapidSubjectSetting?.value || 'mailto:admin@plexrequest.app';
        
        // Validate VAPID subject format
        if (!this.isValidVapidSubject(vapidSubject)) {
          logger.warn(`Invalid VAPID subject "${vapidSubject}", using fallback`);
          vapidSubject = 'mailto:admin@plexrequest.app';
        }
        
        webpush.setVapidDetails(
          vapidSubject,
          this.vapidKeys.publicKey,
          this.vapidKeys.privateKey
        );
        
        this.initialized = true;
        logger.info('Push notification service initialized');
      } else {
        logger.error('Failed to initialize push notification service: No VAPID keys');
      }
    } catch (error) {
      logger.error('Failed to initialize push notification service:', error);
    }
  }

  /**
   * Ensure VAPID keys exist, generate if they don't
   */
  private async ensureVapidKeys(): Promise<void> {
    try {
      // Try to get existing VAPID keys from settings
      const publicKeySetting = await settingsService.getSetting('push_vapid_public_key');
      const privateKeySetting = await settingsService.getSetting('push_vapid_private_key');
      
      if (publicKeySetting?.value && privateKeySetting?.value) {
        this.vapidKeys = {
          publicKey: publicKeySetting.value,
          privateKey: privateKeySetting.value
        };
        logger.info('Existing VAPID keys loaded');
        return;
      }
      
      // Generate new VAPID keys
      logger.info('Generating new VAPID keys...');
      this.vapidKeys = webpush.generateVAPIDKeys();
      
      // Save to settings
      await settingsService.updateSetting('push_vapid_public_key', this.vapidKeys.publicKey);
      await settingsService.updateSetting('push_vapid_private_key', this.vapidKeys.privateKey);
      
      logger.info('New VAPID keys generated and saved');
    } catch (error) {
      logger.error('Failed to ensure VAPID keys:', error);
      throw error;
    }
  }

  /**
   * Get VAPID public key for client registration
   */
  getVapidPublicKey(): string | null {
    return this.vapidKeys?.publicKey || null;
  }

  /**
   * Check if push notifications are configured
   */
  async isConfigured(): Promise<boolean> {
    try {
      const enabledSetting = await settingsService.getSetting('push_notifications_enabled');
      return this.initialized && enabledSetting?.value === 'true';
    } catch (error) {
      logger.error('Error checking push notification configuration:', error);
      return false;
    }
  }


  /**
   * Save push subscription to database
   */
  async saveSubscription(subscriptionData: PushSubscriptionData): Promise<boolean> {
    try {
      // Log subscription save attempt
      logger.debug(`Saving push subscription for ${subscriptionData?.username}`);

      // Validate subscription data before database insert
      if (!subscriptionData.endpoint ||
          !subscriptionData.keys ||
          !subscriptionData.keys.p256dh ||
          !subscriptionData.keys.auth ||
          subscriptionData.keys.p256dh === null ||
          subscriptionData.keys.auth === null ||
          subscriptionData.keys.p256dh === '' ||
          subscriptionData.keys.auth === '') {
        logger.error('Invalid subscription data passed to saveSubscription:', {
          hasEndpoint: !!subscriptionData.endpoint,
          hasKeys: !!subscriptionData.keys,
          p256dh: subscriptionData.keys?.p256dh,
          auth: subscriptionData.keys?.auth,
          p256dhType: typeof subscriptionData.keys?.p256dh,
          authType: typeof subscriptionData.keys?.auth
        });
        return false;
      }

      await pool.query(`
        INSERT INTO push_subscriptions (
          endpoint, p256dh, auth, p256dh_key, auth_key, user_agent, user_id, user_id_int, username, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT (endpoint)
        DO UPDATE SET
          p256dh = EXCLUDED.p256dh,
          auth = EXCLUDED.auth,
          p256dh_key = EXCLUDED.p256dh_key,
          auth_key = EXCLUDED.auth_key,
          user_agent = EXCLUDED.user_agent,
          user_id = EXCLUDED.user_id,
          user_id_int = EXCLUDED.user_id_int,
          username = EXCLUDED.username,
          updated_at = CURRENT_TIMESTAMP
      `, [
        subscriptionData.endpoint,
        subscriptionData.keys.p256dh, // OLD p256dh column
        subscriptionData.keys.auth,   // OLD auth column
        subscriptionData.keys.p256dh, // NEW p256dh_key column
        subscriptionData.keys.auth,   // NEW auth_key column
        subscriptionData.userAgent,
        subscriptionData.userId || null, // Legacy user_id field (integer, not string)
        subscriptionData.userId || null, // New user_id_int field (integer)
        subscriptionData.username || null // New username field
      ]);

      logger.info('Push subscription saved to database');
      return true;
    } catch (error) {
      logger.error('Failed to save push subscription:', error);
      return false;
    }
  }

  /**
   * Remove push subscription from database
   */
  async removeSubscription(endpoint: string): Promise<boolean> {
    try {
      const result = await pool.query(`
        DELETE FROM push_subscriptions WHERE endpoint = $1
      `, [endpoint]);

      logger.info(`Removed ${result.rowCount} push subscription(s)`);
      return true;
    } catch (error) {
      logger.error('Failed to remove push subscription:', error);
      return false;
    }
  }

  /**
   * Get all active push subscriptions
   */
  async getActiveSubscriptions(): Promise<PushSubscriptionData[]> {
    try {
      // Get configurable expiry days
      const expirySetting = await settingsService.getSetting('push_subscription_expiry_days');
      const expiryDays = parseInt(expirySetting?.value || '30', 10);
      
      const result = await pool.query(`
        SELECT endpoint, p256dh_key, auth_key, user_agent, user_id
        FROM push_subscriptions
        WHERE created_at > CURRENT_TIMESTAMP - INTERVAL '${expiryDays} days'
        ORDER BY updated_at DESC
      `);

      return result.rows.map(row => ({
        endpoint: row.endpoint,
        keys: {
          p256dh: row.p256dh_key,
          auth: row.auth_key
        },
        userAgent: row.user_agent,
        userId: row.user_id
      }));
    } catch (error) {
      logger.error('Failed to get active subscriptions:', error);
      return [];
    }
  }

  /**
   * Get active push subscriptions filtered by user notification preferences
   */
  async getActiveSubscriptionsForNotificationType(
    notificationType: NotificationType,
    options?: { adminOnly?: boolean }
  ): Promise<PushSubscriptionData[]> {
    try {
      const adminOnly = options?.adminOnly ?? false;
      // Get configurable expiry days
      const expirySetting = await settingsService.getSetting('push_subscription_expiry_days');
      const expiryDays = parseInt(expirySetting?.value || '30', 10);

      const result = adminOnly
        ? await pool.query(`
            SELECT ps.endpoint, ps.p256dh_key, ps.auth_key, ps.user_agent, ps.user_id, ps.user_id_int, COALESCE(ps.username, u.username) as username
            FROM push_subscriptions ps
            JOIN users u ON (
              (ps.user_id_int IS NOT NULL AND u.id = ps.user_id_int)
              OR (ps.user_id_int IS NULL AND ps.username IS NOT NULL AND u.username = ps.username)
            )
            LEFT JOIN user_notification_preferences unp ON (
              u.id = unp.user_id AND u.username = unp.username
            )
            WHERE ps.created_at > CURRENT_TIMESTAMP - INTERVAL '${expiryDays} days'
              AND u.is_admin = true
              AND (
                -- If user has no preferences set, default to enabled (for backward compatibility)
                unp.${notificationType} IS NULL OR unp.${notificationType} = true
              )
            ORDER BY ps.updated_at DESC
          `)
        : await pool.query(`
            SELECT ps.endpoint, ps.p256dh_key, ps.auth_key, ps.user_agent, ps.user_id, ps.user_id_int, ps.username
            FROM push_subscriptions ps
            LEFT JOIN user_notification_preferences unp ON (
              ps.user_id_int = unp.user_id AND ps.username = unp.username
            )
            WHERE ps.created_at > CURRENT_TIMESTAMP - INTERVAL '${expiryDays} days'
              AND (
                -- If user has no preferences set, default to enabled (for backward compatibility)
                unp.${notificationType} IS NULL OR unp.${notificationType} = true
              )
            ORDER BY ps.updated_at DESC
          `);

      return result.rows.map(row => ({
        endpoint: row.endpoint,
        keys: {
          p256dh: row.p256dh_key,
          auth: row.auth_key
        },
        userAgent: row.user_agent,
        userId: row.user_id,
        username: row.username
      }));
    } catch (error) {
      logger.error(`Failed to get active subscriptions for ${notificationType}:`, error);
      return [];
    }
  }

  /**
   * Send push notification to a specific subscription
   */
  async sendNotificationToSubscription(
    subscription: PushSubscriptionData, 
    payload: PushNotificationPayload,
    vapidSubject?: string
  ): Promise<boolean> {
    try {
      if (!this.initialized) {
        // Names the cause and the fix, because the bare "Push service not
        // initialized" this replaced told you nothing about *why* — it fired
        // once per subscription during boot, when `initialize()` simply had not
        // run yet, and read like a configuration error rather than an ordering
        // one. Transports are now initialized before any emitter starts
        // (see index.ts and startupNotificationTransportOrder.test.ts), so
        // reaching this again means either that ordering regressed or VAPID
        // keys failed to load.
        logger.error(
          'Web push unavailable: service not initialized (VAPID keys missing, or initialize() has not run yet) — dropping this send'
        );
        return false;
      }

      const pushSubscription = {
        endpoint: subscription.endpoint,
        keys: subscription.keys
      };

      const normalizedPayload = {
        ...payload,
        url: this.normalizeNotificationUrl(payload.url),
        ...(payload.icon ? { icon: toAppUrl(payload.icon) } : {}),
        ...(payload.badge ? { badge: toAppUrl(payload.badge) } : {})
      };
      const pushPayload = JSON.stringify(normalizedPayload);

      // Prepare options with per-message VAPID details if provided
      const options: webpush.RequestOptions = {};
      if (vapidSubject && this.vapidKeys) {
        options.vapidDetails = {
          subject: vapidSubject,
          publicKey: this.vapidKeys.publicKey,
          privateKey: this.vapidKeys.privateKey
        };
      }

      await webpush.sendNotification(pushSubscription, pushPayload, options);
      logger.debug(`Push notification sent to ${subscription.endpoint.substring(0, 50)}...`);
      
      // Log audit event for notification sent
      try {
        await auditLogService.logEvent(
          null,
          'notification_sent',
          {
            notification_type: `push_${payload.type}`,
            recipient_user_id: subscription.userId || null,
            recipient_username: subscription.username || null,
            push_endpoint: subscription.endpoint.substring(0, 100), // Truncate for privacy
            notification_title: normalizedPayload.title,
            notification_body: normalizedPayload.body,
            request_id: normalizedPayload.requestId || null
          },
          subscription.userId
        );
      } catch (auditError) {
        logger.error('Failed to log audit event for push notification:', auditError);
      }
      
      return true;
    } catch (error: unknown) {
      logger.error('Failed to send push notification:', error);
      
      // Handle expired/invalid subscriptions
      if (error && typeof error === 'object' && 'statusCode' in error) {
        const webPushError = error as { statusCode: number };
        if (webPushError.statusCode === 410 || webPushError.statusCode === 404) {
          logger.info('Subscription expired/invalid, removing from database');
          await this.removeSubscription(subscription.endpoint);
        }
      }
      
      return false;
    }
  }

  /**
   * Send push notification to all active subscriptions
   */
  async sendNotificationToAll(payload: PushNotificationPayload): Promise<{ sent: number; failed: number }> {
    try {
      const subscriptions = await this.getActiveSubscriptions();
      
      if (subscriptions.length === 0) {
        logger.info('No active push subscriptions found');
        return { sent: 0, failed: 0 };
      }

      logger.info(`Sending push notification to ${subscriptions.length} subscriptions`);
      
      let sent = 0;
      let failed = 0;

      // Send notifications concurrently but with a limit to avoid overwhelming
      const batchSize = 10;
      for (let i = 0; i < subscriptions.length; i += batchSize) {
        const batch = subscriptions.slice(i, i + batchSize);
        
        const promises = batch.map(async (subscription) => {
          const success = await this.sendNotificationToSubscription(subscription, payload);
          return success ? 'sent' : 'failed';
        });

        const results = await Promise.all(promises);
        sent += results.filter(r => r === 'sent').length;
        failed += results.filter(r => r === 'failed').length;

        // Small delay between batches
        if (i + batchSize < subscriptions.length) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }

      logger.info(`Push notification results: ${sent} sent, ${failed} failed`);
      return { sent, failed };
    } catch (error) {
      logger.error('Failed to send push notifications to all:', error);
      return { sent: 0, failed: 0 };
    }
  }

  /**
   * Send push notification to subscriptions filtered by user preferences
   */
  async sendNotificationWithUserFiltering(
    payload: PushNotificationPayload,
    notificationType: NotificationType,
    options?: { adminOnly?: boolean }
  ): Promise<{ sent: number; failed: number }> {
    const webPush = this.broadcastWebPush(payload, notificationType, options);
    const apns = apnsService.isReady()
      ? apnsService.sendBroadcast(notificationType, payload, options)
      : Promise.resolve({ sent: 0, failed: 0 });

    const [w, a] = await Promise.all([webPush, apns]);
    if (a.sent + a.failed > 0) {
      logger.info(`APNs broadcast (${notificationType}): ${a.sent} sent, ${a.failed} failed`);
    }
    return { sent: w.sent + a.sent, failed: w.failed + a.failed };
  }

  private async broadcastWebPush(
    payload: PushNotificationPayload,
    notificationType: NotificationType,
    options?: { adminOnly?: boolean }
  ): Promise<{ sent: number; failed: number }> {
    try {
      const subscriptions = await this.getActiveSubscriptionsForNotificationType(notificationType, options);
      if (subscriptions.length === 0) {
        logger.info(`No active web push subscriptions for ${notificationType}`);
        return { sent: 0, failed: 0 };
      }
      const vapidSubject = await this.getVapidSubjectForType(payload.type);
      logger.info(`Sending web push to ${subscriptions.length} subscriptions (${notificationType})`);
      return await this.dispatchWebPushInBatches(subscriptions, payload, vapidSubject);
    } catch (error) {
      logger.error(`Web push broadcast failed (${notificationType}):`, error);
      return { sent: 0, failed: 0 };
    }
  }

  async sendNotificationToUser(
    payload: PushNotificationPayload,
    userId: number,
    notificationType: NotificationType
  ): Promise<{ sent: number; failed: number }> {
    const webPush = this.userWebPush(payload, userId, notificationType);
    const apns = apnsService.isReady()
      ? apnsService.sendToUser(userId, notificationType, payload)
      : Promise.resolve({ sent: 0, failed: 0 });

    const [w, a] = await Promise.all([webPush, apns]);
    if (a.sent + a.failed > 0) {
      logger.info(`APNs to user ${userId} (${notificationType}): ${a.sent} sent, ${a.failed} failed`);
    }
    return { sent: w.sent + a.sent, failed: w.failed + a.failed };
  }

  private async userWebPush(
    payload: PushNotificationPayload,
    userId: number,
    notificationType: NotificationType
  ): Promise<{ sent: number; failed: number }> {
    try {
      const expirySetting = await settingsService.getSetting('push_subscription_expiry_days');
      const expiryDays = parseInt(expirySetting?.value || '30', 10);

      const result = await pool.query(`
        SELECT ps.endpoint, ps.p256dh_key, ps.auth_key, ps.user_agent, ps.user_id, ps.user_id_int, ps.username
        FROM push_subscriptions ps
        LEFT JOIN user_notification_preferences unp ON (
          ps.user_id_int = unp.user_id AND ps.username = unp.username
        )
        WHERE ps.created_at > CURRENT_TIMESTAMP - INTERVAL '${expiryDays} days'
          AND ps.user_id_int = $1
          AND (unp.${notificationType} IS NULL OR unp.${notificationType} = true)
        ORDER BY ps.updated_at DESC
      `, [userId]);

      if (result.rows.length === 0) {
        logger.info(`No active web push subscriptions for user ${userId} (${notificationType})`);
        return { sent: 0, failed: 0 };
      }

      const subscriptions = result.rows.map(row => ({
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh_key, auth: row.auth_key },
        userAgent: row.user_agent,
        userId: row.user_id,
        userIdInt: row.user_id_int,
        username: row.username,
      }));
      const vapidSubject = await this.getVapidSubjectForType(payload.type);
      const dispatched = await this.dispatchWebPushInBatches(subscriptions, payload, vapidSubject);
      logger.info(`Web push to user ${userId}: ${dispatched.sent} sent, ${dispatched.failed} failed`);
      return dispatched;
    } catch (error) {
      logger.error(`Web push to user ${userId} (${notificationType}) failed:`, error);
      return { sent: 0, failed: 0 };
    }
  }

  // Concurrent fan-out within batches of 10, with a 100ms gap between batches
  // to avoid overwhelming downstream push gateways.
  private async dispatchWebPushInBatches(
    subscriptions: PushSubscriptionData[],
    payload: PushNotificationPayload,
    vapidSubject: string | undefined
  ): Promise<{ sent: number; failed: number }> {
    let sent = 0;
    let failed = 0;
    const batchSize = 10;
    for (let i = 0; i < subscriptions.length; i += batchSize) {
      const batch = subscriptions.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((sub) => this.sendNotificationToSubscription(sub, payload, vapidSubject))
      );
      const okCount = results.filter(Boolean).length;
      sent += okCount;
      failed += batch.length - okCount;
      if (i + batchSize < subscriptions.length) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    return { sent, failed };
  }

  /**
   * Send test push notification
   */
  async sendTestNotification(endpoint?: string): Promise<boolean> {
    try {
      const testPayload: PushNotificationPayload = {
        title: '🎬 Test Notification',
        body: 'This is a test push notification from Drovie!',
        icon: '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: 'test-notification',
        type: 'request_acknowledgment',
        url: '/',
        requireInteraction: false
      };

      if (!endpoint) {
        // Intentionally refuse to broadcast tests to all users/devices.
        // Tests must always be explicitly targeted (endpoint, device, or user-scoped route).
        logger.warn('Refusing to send untargeted test notification (no endpoint provided)');
        return false;
      }

      // Send to specific endpoint
      const subscription = await this.getSubscriptionByEndpoint(endpoint);
      if (subscription) {
        const vapidSubject = await this.getVapidSubjectForType('request_acknowledgment');
        return await this.sendNotificationToSubscription(subscription, testPayload, vapidSubject);
      } else {
        logger.error('Subscription not found for endpoint');
        return false;
      }
    } catch (error) {
      logger.error('Failed to send test notification:', error);
      return false;
    }
  }

  /**
   * Send a test push notification to all devices for a specific user.
   * This is the safe default for in-app "Test Notification".
   */
  async sendTestNotificationToUser(userId: number): Promise<boolean> {
    try {
      // Get content settings
      const iconSetting = await settingsService.getSetting('push_default_icon_url');

      const payload: PushNotificationPayload = {
        title: '🧪 Test Notification',
        body: 'If you can read this, push is working.',
        icon: iconSetting?.value || '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: 'test-notification',
        type: 'request_acknowledgment',
        url: '/',
        requireInteraction: false,
        vibrate: [200, 100, 200]
      };

      const result = await this.sendNotificationToUser(payload, userId, 'notify_on_my_requests');
      return result.sent > 0;
    } catch (error) {
      logger.error(`Failed to send test notification to user ${userId}:`, error);
      return false;
    }
  }

  /**
   * Get subscription by endpoint
   */
  private async getSubscriptionByEndpoint(endpoint: string): Promise<PushSubscriptionData | null> {
    try {
      const result = await pool.query(`
        SELECT endpoint, p256dh_key, auth_key, user_agent, user_id
        FROM push_subscriptions
        WHERE endpoint = $1
      `, [endpoint]);

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      return {
        endpoint: row.endpoint,
        keys: {
          p256dh: row.p256dh_key,
          auth: row.auth_key
        },
        userAgent: row.user_agent,
        userId: row.user_id
      };
    } catch (error) {
      logger.error('Failed to get subscription by endpoint:', error);
      return null;
    }
  }

  /**
   * Process notification template with variable substitution
   */
  private processTemplate(template: string, variables: Record<string, string | number>): string {
    let processed = template;
    
    // Replace all variables in the format {variableName}
    Object.entries(variables).forEach(([key, value]) => {
      const regex = new RegExp(`\\{${key}\\}`, 'g');
      processed = processed.replace(regex, value?.toString() || '');
    });
    
    return processed;
  }

  /**
   * Warn once if a template URL looks suspicious.
   */
  private warnIfSuspiciousUrlTemplate(settingKey: string, url?: string, actor?: NotificationActor): void {
    if (this.warnedTemplateKeys.has(settingKey)) {
      return;
    }

    if (!url || typeof url !== 'string') {
      return;
    }

    const reasons: string[] = [];
    if (url.includes('{requestId}')) {
      reasons.push('contains {requestId}');
    }
    if (url.includes('{mediaType}')) {
      reasons.push('contains {mediaType}');
    }

    if (reasons.length === 0) {
      return;
    }

    const actorContext = actor || { type: 'system' };
    logger.warn('Push notification template URL may be invalid', {
      settingKey,
      url,
      reasons,
      actor: actorContext
    });
    this.warnedTemplateKeys.add(settingKey);
  }

  /**
   * Normalize notification URL to ensure it's valid for the app base path.
   */
  private normalizeNotificationUrl(url?: string): string {
    return toAppUrl(url);
  }

  /**
   * Validate VAPID subject format
   */
  private isValidVapidSubject(subject: string): boolean {
    if (!subject || subject.trim().length === 0) {
      return false;
    }
    
    const trimmed = subject.trim();
    
    // Must be either mailto: or https: URL
    return trimmed.startsWith('mailto:') || trimmed.startsWith('https:');
  }

  /**
   * Get VAPID subject for specific notification type
   */
  private async getVapidSubjectForType(notificationType: PushNotificationPayload['type']): Promise<string | undefined> {
    try {
      let settingKey: string;

      switch (notificationType) {
        case 'request_acknowledgment':
          settingKey = 'push_vapid_subject_user_ack';
          break;
        case 'admin_new_request':
          settingKey = 'push_vapid_subject_admin_request';
          break;
        case 'media_available':
          settingKey = 'push_vapid_subject_media_available';
          break;
        case 'torrent_available':
          settingKey = 'push_vapid_subject_torrent_available';
          break;
        case 'taste_profile_updated':
          settingKey = 'push_vapid_subject_taste_profile_updated';
          break;
        default:
          settingKey = 'push_vapid_subject'; // fallback
      }
      
      // Try per-notification type setting first
      const setting = await settingsService.getSetting(settingKey);
      if (setting?.value && this.isValidVapidSubject(setting.value)) {
        return setting.value;
      }
      
      // Fallback to global setting
      const globalSetting = await settingsService.getSetting('push_vapid_subject');
      if (globalSetting?.value && this.isValidVapidSubject(globalSetting.value)) {
        return globalSetting.value;
      }
      
      // Final fallback to hardcoded valid subject
      return 'mailto:admin@plexrequest.app';
    } catch (error) {
      logger.error(`Failed to get VAPID subject for notification type ${notificationType}:`, error);
      return 'mailto:admin@plexrequest.app';
    }
  }

  /**
   * Get notification template settings
   */
  private async getNotificationTemplate(type: 'torrent_available', actor?: NotificationActor): Promise<{
    title: string;
    body: string;
    url: string;
  }> {
    try {
      const [titleSetting, bodySetting, urlSetting] = await Promise.all([
        settingsService.getSetting(`push_template_${type}_title`),
        settingsService.getSetting(`push_template_${type}_body`),
        settingsService.getSetting(`push_template_${type}_url`)
      ]);

      const urlValue = urlSetting?.value || '/';
      this.warnIfSuspiciousUrlTemplate(`push_template_${type}_url`, urlValue, actor);

      return {
        title: titleSetting?.value || '',
        body: bodySetting?.value || '',
        url: urlValue
      };
    } catch (error) {
      logger.error(`Failed to get notification template for ${type}:`, error);
      // Return fallback values
      return {
        title: 'Drovie',
        body: 'You have a new notification',
        url: '/'
      };
    }
  }

  /**
   * Send unified admin torrent available notification
   * Works for both movies and TV shows
   */
  async sendAdminTorrentAvailableNotification(
    data: MediaNotificationData & {
      requesterName: string;
      torrentCount: number;
      bestQuality?: string | null;
      bestSeeders?: number;
    },
    options?: { actor?: NotificationActor }
  ): Promise<void> {
    try {
      // Check if push notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        logger.info('Push notifications are globally disabled');
        return;
      }
      if (!(await isNotificationEventEnabled('push', 'torrent_available' as NotificationEvent))) {
        logger.debug('Skipping torrent_available push: turned off in notification settings');
        return;
      }

      // Get template settings
      const actor = options?.actor || { type: 'system' };
      const template = await this.getNotificationTemplate('torrent_available', actor);
      
      // Build unified media template variables
      const mediaVariables = this.buildMediaTemplateVariables(data);
      
      // Add torrent-specific variables
      const variables = {
        ...mediaVariables,
        requesterName: data.requesterName,
        torrentCount: data.torrentCount,
        bestQuality: data.bestQuality || '',
        bestSeeders: data.bestSeeders || 0
      };

      const posterPath = await this.getPosterPathByRequestId(data.requestId, data.mediaType);
      const posterUrl = buildPosterUrl(posterPath);

      const payload: PushNotificationPayload = {
        title: this.processTemplate(template.title, variables),
        body: this.processTemplate(template.body, variables),
        icon: '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: `admin-torrent-${data.requestId}`,
        type: 'torrent_available',
        url: this.processTemplate(template.url, variables),
        requestId: data.requestId,
        requireInteraction: true, // Admin notifications should require interaction
        vibrate: [200, 100, 200, 100, 200],
        posterUrl,
      };

      await notificationLogService.recordForAdmins({
        type: 'admin_torrent_available',
        title: payload.title,
        body: payload.body,
        data: { request_id: payload.requestId, url: payload.url, tag: payload.tag, media_title: data.mediaTitle, media_type: data.mediaType, poster_path: posterPath }
      });

      await this.sendNotificationWithUserFiltering(payload, 'notify_on_torrent_available', { adminOnly: true });
    } catch (error) {
      logger.error('Failed to send admin torrent available push notification:', error);
    }
  }

  /**
   * Send movie rejected push notification
   */
  async sendMovieRejectedNotification(data: {
    movieTitle: string;
    movieYear?: string;
    movieId: number;
    requestId: number | string;
    userId: number;
    rejectionReason: string;
  }): Promise<void> {
    try {
      // Check if push notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        logger.info('Push notifications are globally disabled');
        return;
      }
      if (!(await isNotificationEventEnabled('push', 'user_request' as NotificationEvent))) {
        logger.debug('Skipping user_request push: turned off in notification settings');
        return;
      }

      // Using hardcoded template for rejection notifications since templates don't support rejection type

      const posterPath = await this.getPosterPathByRequestId(data.requestId, 'movie');
      const posterUrl = buildPosterUrl(posterPath);

      const payload: PushNotificationPayload = {
        title: `Request declined: ${data.movieTitle}`,
        body: `Your request for "${data.movieTitle}" was declined. Reason: ${data.rejectionReason}`,
        icon: '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: `rejected-${data.requestId}`,
        type: 'request_acknowledgment',
        url: `/requests`,
        requestId: data.requestId,
        requireInteraction: true,
        vibrate: [300, 200, 300],
        posterUrl,
      };

      await notificationLogService.record({
        userId: data.userId,
        type: 'request_rejected',
        title: payload.title,
        body: payload.body,
        data: { request_id: payload.requestId, url: payload.url, tag: payload.tag, media_title: data.movieTitle, poster_path: posterPath }
      });

      await this.sendNotificationToUser(payload, data.userId, 'notify_on_my_requests');
    } catch (error) {
      logger.error('Failed to send movie rejected push notification:', error);
    }
  }

  // =============================================
  // UNIFIED MEDIA NOTIFICATION METHODS
  // =============================================

  /**
   * Get unified media notification template settings
   * Supports both movies and TV shows with dynamic placeholders
   */
  private async getMediaNotificationTemplate(
    type: 'media_available' | 'media_request_ack' | 'admin_media_request',
    actor?: NotificationActor
  ): Promise<{
    title: string;
    body: string;
    url: string;
  }> {
    try {
      const [titleSetting, bodySetting, urlSetting] = await Promise.all([
        settingsService.getSetting(`push_template_${type}_title`),
        settingsService.getSetting(`push_template_${type}_body`),
        settingsService.getSetting(`push_template_${type}_url`)
      ]);

      // Provide sensible defaults if settings don't exist yet
      const defaults: Record<string, { title: string; body: string; url: string }> = {
        'media_available': {
          title: '{mediaEmoji} Ready to watch',
          body: '"{mediaTitle}" is now ready to watch on Plex!{mediaDetails}',
          url: '/{mediaRoute}/{mediaId}{episodePath}'
        },
        'media_request_ack': {
          title: '{mediaEmoji} Request Received',
          body: 'Your request for "{mediaTitle}" has been received!{mediaDetails}',
          url: '/requests'
        },
        'admin_media_request': {
          title: '{mediaEmoji} New {mediaType} Request',
          body: '"{mediaTitle}" requested by {requesterName}{mediaDetails}',
          url: '/requests'
        }
      };

      const fallback = defaults[type] || defaults['media_available'];

      const urlValue = urlSetting?.value || fallback.url;
      this.warnIfSuspiciousUrlTemplate(`push_template_${type}_url`, urlValue, actor);

      return {
        title: titleSetting?.value || fallback.title,
        body: bodySetting?.value || fallback.body,
        url: urlValue
      };
    } catch (error) {
      logger.error(`Failed to get media notification template for ${type}:`, error);
      return {
        title: '{mediaEmoji} Notification',
        body: 'You have a notification about "{mediaTitle}"',
        url: '/requests'
      };
    }
  }

  // Returns the user's plex.tv avatar URL, or undefined. Never throws — a
  // missing avatar shouldn't fail the surrounding notification dispatch.
  private async lookupUserThumb(userId: number): Promise<string | undefined> {
    try {
      const r = await pool.query<{ thumb: string | null }>(
        'SELECT thumb FROM users WHERE id = $1',
        [userId]
      );
      return r.rows[0]?.thumb ?? undefined;
    } catch (err) {
      logger.warn(`Failed to look up thumb for user ${userId}:`, err);
      return undefined;
    }
  }

  private async getPosterPathByRequestId(
    requestId: number | string,
    mediaType: 'movie' | 'tvshow'
  ): Promise<string | null> {
    try {
      // TV episode requests live in `requests` (content_type='episode') with
      // show metadata on `tv_shows` via show_id. Movies store poster_path
      // inline on `requests`.
      const sql = mediaType === 'tvshow'
        ? `SELECT ts.poster_path
             FROM requests r
             JOIN tv_shows ts ON ts.id = r.show_id
            WHERE r.id = $1 AND r.content_type = 'episode'
            LIMIT 1`
        : `SELECT poster_path FROM requests WHERE id = $1 LIMIT 1`;
      const result = await pool.query(sql, [requestId]);
      return result.rows[0]?.poster_path ?? null;
    } catch (err) {
      logger.warn(`getPosterPathByRequestId(${requestId}, ${mediaType}) failed:`, err);
      return null;
    }
  }

  /**
   * Build unified media template variables from MediaNotificationData
   * Converts media-specific data into template placeholders
   */
  private buildMediaTemplateVariables(data: MediaNotificationData): Record<string, string | number> {
    const isMovie = data.mediaType === 'movie';

    // Build mediaDetails string for TV shows
    let mediaDetails = '';
    if (!isMovie && data.episodeDetails) {
      mediaDetails = ` ${data.episodeDetails}`;
    } else if (!isMovie && data.seasonNumber && data.episodeNumbers && data.episodeNumbers.length > 0) {
      mediaDetails = ` Season ${data.seasonNumber}: Episode${data.episodeNumbers.length > 1 ? 's' : ''} ${data.episodeNumbers.join(', ')}`;
    }

    const mediaRoute = isMovie ? 'movie' : 'tv';
    const seasonNumber = !isMovie ? data.seasonNumber : undefined;
    const episodeNumber = !isMovie && data.seasonNumber && data.episodeNumbers?.length === 1
      ? data.episodeNumbers[0]
      : undefined;
    const episodePath = seasonNumber && episodeNumber
      ? `/season/${seasonNumber}/episode/${episodeNumber}`
      : '';

    return {
      mediaTitle: data.mediaTitle,
      mediaType: isMovie ? 'Movie' : 'TV Show',
      mediaRoute,
      seasonNumber: seasonNumber ?? '',
      episodeNumber: episodeNumber ?? '',
      episodePath,
      mediaYear: data.mediaYear || '',
      mediaId: data.mediaId,
      requestId: data.requestId,
      mediaEmoji: isMovie ? '🎬' : '📺',
      mediaDetails: mediaDetails,
      // Also include legacy movie placeholders for backward compatibility
      movieTitle: data.mediaTitle,
      movieYear: data.mediaYear || '',
      movieId: data.mediaId
    };
  }

  /**
   * Has this user already been told this request is available, recently?
   *
   * Backstop, not the primary mechanism: correctness belongs to the atomic
   * guard in `updateRequestToAvailable` (see CLAUDE.md's availability-flip
   * contract). This bounds the damage when something re-arms that guard in a
   * loop — as a title-vs-TMDB probe disagreement once did, delivering the same
   * "Movie Available!" push every hour for a day.
   *
   * Fails open: a lookup error must never swallow a legitimate notification.
   *
   * Public because the email half of an availability announcement is sent by
   * `availabilityCheckService`, outside this service — gating only the push
   * would have left the requester receiving 24 duplicate *emails* in a rerun of
   * the incident this exists to bound.
   */
  async wasMediaAvailableRecentlySent(userId: number, requestId: string | number): Promise<boolean> {
    try {
      const result = await pool.query(
        `SELECT 1
         FROM notifications
         WHERE user_id = $1
           AND type = 'media_available'
           AND data->>'request_id' = $2
           AND created_at > NOW() - ($3 || ' hours')::interval
         LIMIT 1`,
        [userId, String(requestId), String(MEDIA_AVAILABLE_COOLDOWN_HOURS)]
      );
      return (result.rowCount ?? 0) > 0;
    } catch (error) {
      logger.error(`Media-available cooldown lookup failed for user ${userId}, request ${requestId}:`, error);
      return false;
    }
  }

  /**
   * Send unified media available push notification
   * Works for both movies and TV shows using unified templates
   */
  async sendMediaAvailableNotification(data: MediaNotificationData, options?: { actor?: NotificationActor }): Promise<void> {
    try {
      // Check if push notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        logger.info('Push notifications are globally disabled');
        return;
      }
      if (!(await isNotificationEventEnabled('push', 'media_available' as NotificationEvent))) {
        logger.debug('Skipping media_available push: turned off in notification settings');
        return;
      }

      // Suppress before the inbox write, not after: a notification we decided
      // not to deliver should leave no trace in the user's history either.
      if (await this.wasMediaAvailableRecentlySent(data.userId, data.requestId)) {
        logger.warn(
          `Suppressed duplicate media-available notification for user ${data.userId}, request ${data.requestId} ("${data.mediaTitle}") — already notified within ${MEDIA_AVAILABLE_COOLDOWN_HOURS}h`
        );
        return;
      }

      // Get unified media template
      const actor = options?.actor || { type: 'system' };
      const template = await this.getMediaNotificationTemplate('media_available', actor);

      // Build template variables
      const variables = this.buildMediaTemplateVariables(data);

      const posterPath = await this.getPosterPathByRequestId(data.requestId, data.mediaType);
      const posterUrl = buildPosterUrl(posterPath);

      const payload: PushNotificationPayload = {
        title: this.processTemplate(template.title, variables),
        body: this.processTemplate(template.body, variables),
        icon: '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: `media-available-${data.requestId}`,
        type: 'media_available',
        url: this.processTemplate(template.url, variables),
        requestId: data.requestId,
        requireInteraction: false,
        vibrate: [200, 100, 200, 100, 200],
        posterUrl,
      };

      await notificationLogService.record({
        userId: data.userId,
        type: 'media_available',
        title: payload.title,
        body: payload.body,
        data: { request_id: payload.requestId, url: payload.url, tag: payload.tag, media_title: data.mediaTitle, media_type: data.mediaType, media_id: data.mediaId, poster_path: posterPath }
      });

      // Use unified media_available preference (falls back to movie_available for compatibility)
      const delivery = await this.sendNotificationToUser(payload, data.userId, 'notify_on_media_available');

      // Report what actually happened. This used to be an unconditional
      // "Sent ..." logged after the call with the result discarded, so a
      // notification that reached nobody was indistinguishable from one that
      // reached every device — which is how a five-minute window where both
      // transports were uninitialized read as healthy in production.
      const summary = `${delivery.sent} sent, ${delivery.failed} failed`;
      if (delivery.sent > 0) {
        logger.info(
          `Delivered ${data.mediaType} available notification for "${data.mediaTitle}" to user ${data.userId} (${summary})`
        );
      } else {
        logger.warn(
          `Delivered no ${data.mediaType} available push for "${data.mediaTitle}" to user ${data.userId} (${summary}) — inbox row was still written`
        );
      }
    } catch (error) {
      logger.error('Failed to send media available push notification:', error);
    }
  }

  /**
   * Send unified media request acknowledgment push notification
   * Works for both movies and TV shows
   */
  async sendMediaRequestAcknowledgmentNotification(data: MediaNotificationData, options?: { actor?: NotificationActor }): Promise<void> {
    try {
      // Check if push notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        logger.info('Push notifications are globally disabled');
        return;
      }
      if (!(await isNotificationEventEnabled('push', 'user_request' as NotificationEvent))) {
        logger.debug('Skipping user_request push: turned off in notification settings');
        return;
      }

      // Get content settings and templates
      const actor = options?.actor || { id: data.userId, type: 'user' };
      const [iconSetting, requireInteractionSetting, vibrationSetting, enableVibrationSetting, template] = await Promise.all([
        settingsService.getSetting('push_default_icon_url'),
        settingsService.getSetting('push_require_interaction_user'),
        settingsService.getSetting('push_vibration_pattern'),
        settingsService.getSetting('push_enable_vibration'),
        this.getMediaNotificationTemplate('media_request_ack', actor)
      ]);

      // Build template variables
      const variables = this.buildMediaTemplateVariables(data);

      const vibrationPattern = enableVibrationSetting?.value === 'true' ?
        (vibrationSetting?.value?.split(',').map(n => parseInt(n.trim(), 10)) || [200, 100, 200]) :
        undefined;

      const posterPath = await this.getPosterPathByRequestId(data.requestId, data.mediaType);
      const posterUrl = buildPosterUrl(posterPath);

      const payload: PushNotificationPayload = {
        title: this.processTemplate(template.title, variables),
        body: this.processTemplate(template.body, variables),
        icon: iconSetting?.value || '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: `media-request-${data.requestId}`,
        type: 'request_acknowledgment',
        url: this.processTemplate(template.url, variables),
        requestId: data.requestId,
        requireInteraction: requireInteractionSetting?.value === 'true',
        vibrate: vibrationPattern,
        posterUrl,
      };

      await notificationLogService.record({
        userId: data.userId,
        type: 'request_acknowledgment',
        title: payload.title,
        body: payload.body,
        data: { request_id: payload.requestId, url: payload.url, tag: payload.tag, media_title: data.mediaTitle, media_type: data.mediaType, poster_path: posterPath }
      });

      await this.sendNotificationToUser(payload, data.userId, 'notify_on_my_requests');

      logger.info(`Sent ${data.mediaType} request acknowledgment for "${data.mediaTitle}" to user ${data.userId}`);
    } catch (error) {
      logger.error('Failed to send media request acknowledgment push notification:', error);
    }
  }

  /**
   * Send unified admin new media request push notification
   * Works for both movies and TV shows
   */
  async sendAdminNewMediaRequestNotification(
    data: MediaNotificationData & { requesterName?: string },
    options?: { actor?: NotificationActor }
  ): Promise<void> {
    try {
      // Check if push notifications are globally enabled
      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        logger.info('Push notifications are globally disabled');
        return;
      }
      if (!(await isNotificationEventEnabled('push', 'admin_request' as NotificationEvent))) {
        logger.debug('Skipping admin_request push: turned off in notification settings');
        return;
      }

      // Get content settings and templates
      const actor = options?.actor || { id: data.userId, username: data.requesterName, type: 'user' };
      const [iconSetting, requireInteractionSetting, vibrationSetting, enableVibrationSetting, template] = await Promise.all([
        settingsService.getSetting('push_default_icon_url'),
        settingsService.getSetting('push_require_interaction_admin'),
        settingsService.getSetting('push_vibration_pattern'),
        settingsService.getSetting('push_enable_vibration'),
        this.getMediaNotificationTemplate('admin_media_request', actor)
      ]);

      // Build template variables with requester info
      const variables = {
        ...this.buildMediaTemplateVariables(data),
        requesterName: data.requesterName || 'Unknown'
      };

      const vibrationPattern = enableVibrationSetting?.value === 'true' ?
        (vibrationSetting?.value?.split(',').map(n => parseInt(n.trim(), 10)) || [300, 100, 300, 100, 300]) :
        undefined;

      const posterPath = await this.getPosterPathByRequestId(data.requestId, data.mediaType);
      const posterUrl = buildPosterUrl(posterPath);

      const payload: PushNotificationPayload = {
        title: this.processTemplate(template.title, variables),
        body: this.processTemplate(template.body, variables),
        icon: iconSetting?.value || '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: `admin-media-request-${data.requestId}`,
        type: 'admin_new_request',
        url: this.processTemplate(template.url, variables),
        requestId: data.requestId,
        requireInteraction: requireInteractionSetting?.value === 'true',
        vibrate: vibrationPattern,
        posterUrl,
      };

      // Snapshot the requester's plex.tv avatar URL into the payload so the
      // inbox can render it without an extra round trip per row. If the user
      // updates their avatar later the URL stays valid (plex.tv ignores stale
      // ?c= cache-busters and still serves the current image).
      const requesterThumb = await this.lookupUserThumb(data.userId);

      await notificationLogService.recordForAdmins({
        type: 'admin_new_request',
        title: payload.title,
        body: payload.body,
        data: { request_id: payload.requestId, url: payload.url, tag: payload.tag, media_title: data.mediaTitle, media_type: data.mediaType, requester_name: data.requesterName, requester_thumb: requesterThumb, poster_path: posterPath }
      });

      await this.sendNotificationWithUserFiltering(payload, 'notify_on_new_requests', { adminOnly: true });

      logger.info(`Sent admin notification for new ${data.mediaType} request: "${data.mediaTitle}"`);
    } catch (error) {
      logger.error('Failed to send admin new media request push notification:', error);
    }
  }

  /**
   * Tell admins a health check broke or recovered (PLX-295). Inbox row for
   * every admin, plus a push to admins who get new-request alerts, since both
   * are "something on the server needs you". Never throws.
   */
  async sendAdminHealthNotification(data: {
    checkId: string;
    label: string;
    message: string;
    recovered: boolean;
  }): Promise<void> {
    try {
      const title = data.recovered ? `${data.label} is working again` : `${data.label} needs attention`;
      const body = data.recovered ? 'Drovie checked and it\'s fine now.' : data.message;
      const url = '/settings/system/status';
      const tag = `admin-health-${data.checkId}`;

      await notificationLogService.recordForAdmins({
        type: 'admin_health',
        title,
        body,
        data: { url, tag, check_id: data.checkId, recovered: data.recovered },
      });

      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') return;

      const iconSetting = await settingsService.getSetting('push_default_icon_url');
      const result = await this.sendNotificationWithUserFiltering({
        title,
        body,
        icon: iconSetting?.value || '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag,
        type: 'admin_health',
        url,
      }, 'notify_on_admin_health', { adminOnly: true });
      logger.info(`Health alert "${title}": ${result.sent} sent, ${result.failed} failed`);
    } catch (error) {
      logger.error('Failed to send admin health notification:', error);
    }
  }

  /**
   * Tell admins Plex indexed a download as a different movie (see
   * services/plexMismatch.ts). Same channels as health alerts: an inbox row for
   * every admin even when push is off, and a push under notify_on_admin_health,
   * since both mean "something on the server needs you". Each channel is
   * isolated so a failed inbox write can't swallow the push. Never throws.
   */
  async sendAdminPlexMismatchNotification(data: {
    requestId: string;
    requestTitle: string;
    requestTmdbId: number;
    match: PlexMismatch;
  }): Promise<void> {
    const matched = data.match.year != null ? `${data.match.title} (${data.match.year})` : data.match.title;
    const title = `${data.requestTitle} matched the wrong movie on Plex`;
    const body = `Plex identified the download as ${matched}. Fix the match in Plex.`;
    const url = `/movie/${data.requestTmdbId}`;
    const tag = `admin-plex-mismatch-${data.requestId}`;

    try {
      const posterPath = await this.getPosterPathByRequestId(data.requestId, 'movie');
      await notificationLogService.recordForAdmins({
        type: 'admin_plex_mismatch',
        title,
        body,
        data: {
          url,
          tag,
          request_id: data.requestId,
          media_title: data.requestTitle,
          media_type: 'movie',
          poster_path: posterPath,
          matched_title: data.match.title,
          matched_year: data.match.year,
          matched_tmdb_id: data.match.tmdbId,
        },
      });
    } catch (error) {
      logger.error('Failed to record admin Plex mismatch inbox row:', error);
    }

    try {
      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') return;

      const iconSetting = await settingsService.getSetting('push_default_icon_url');
      const result = await this.sendNotificationWithUserFiltering({
        title,
        body,
        icon: iconSetting?.value || '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag,
        type: 'admin_plex_mismatch',
        url,
        requestId: data.requestId,
      }, 'notify_on_admin_health', { adminOnly: true });
      logger.info(`Plex mismatch alert "${title}": ${result.sent} sent, ${result.failed} failed`);
    } catch (error) {
      logger.error('Failed to send admin Plex mismatch push:', error);
    }
  }

  /**
   * True when this user already got a "taste profile updated" notification
   * (inbox row) inside the cooldown window. Fails open, like
   * `wasMediaAvailableRecentlySent`: a lookup error sends rather than drops.
   */
  async wasTasteProfileUpdatedRecentlySent(userId: number): Promise<boolean> {
    try {
      const result = await pool.query(
        `SELECT 1
         FROM notifications
         WHERE user_id = $1
           AND type = 'taste_profile_updated'
           AND created_at > NOW() - ($2 || ' hours')::interval
         LIMIT 1`,
        [userId, String(TASTE_PROFILE_UPDATED_COOLDOWN_HOURS)]
      );
      return (result.rowCount ?? 0) > 0;
    } catch (error) {
      logger.error(`Taste-profile cooldown lookup failed for user ${userId}:`, error);
      return false;
    }
  }

  /**
   * Send a push notification when a user's taste profile summary has been
   * regenerated. Fires only on actual summary writes (not background
   * structured-profile rebuilds).
   */
  async sendTasteProfileUpdatedNotification(data: {
    userId: number;
    headline?: string;
  }): Promise<void> {
    try {
      // Suppress before the inbox write: a notification we decided not to
      // deliver should leave no inbox row either. The summary itself is still
      // saved; only the announcement is rate-limited.
      if (await this.wasTasteProfileUpdatedRecentlySent(data.userId)) {
        logger.info(
          `Suppressed taste profile updated notification for user ${data.userId} — already notified within ${TASTE_PROFILE_UPDATED_COOLDOWN_HOURS}h`
        );
        return;
      }

      const trimmedHeadline = data.headline?.trim();
      const body = trimmedHeadline && trimmedHeadline.length > 0
        ? trimmedHeadline
        : 'Your taste profile has new insights based on your recent activity.';

      const urlSetting = await settingsService.getSetting('push_url_taste_profile');
      const url = urlSetting?.value?.trim() || '/personalization/profile';

      const payload: PushNotificationPayload = {
        title: 'Your taste profile was updated',
        body,
        icon: '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: `taste-profile-${data.userId}`,
        type: 'taste_profile_updated',
        url,
        requireInteraction: false,
      };

      // Inbox writes are independent of push delivery preferences — a user who
      // muted banners (or whose admin globally disabled push) still sees the
      // row in-app. So record BEFORE the push_notifications_enabled gate.
      await notificationLogService.record({
        userId: data.userId,
        type: 'taste_profile_updated',
        title: payload.title,
        body: payload.body,
        data: { url: payload.url, tag: payload.tag },
      });

      const globalEnabled = await settingsService.getSetting('push_notifications_enabled');
      if (globalEnabled?.value !== 'true') {
        logger.info('Push notifications are globally disabled; inbox row recorded, skipping push delivery');
        return;
      }

      await this.sendNotificationToUser(payload, data.userId, 'notify_on_taste_profile_updated');

      logger.info(`Sent taste profile updated notification to user ${data.userId}`);
    } catch (error) {
      logger.error('Failed to send taste profile updated push notification:', error);
    }
  }

  /**
   * Cleanup old/expired subscriptions
   */
  async cleanupExpiredSubscriptions(daysOld?: number): Promise<number> {
    try {
      // Use provided daysOld or get from settings
      let expiryDays = daysOld;
      if (expiryDays === undefined) {
        const expirySetting = await settingsService.getSetting('push_subscription_expiry_days');
        expiryDays = parseInt(expirySetting?.value || '30', 10);
      }
      if (!Number.isInteger(expiryDays) || expiryDays < 1) {
        expiryDays = 30;
      }

      const result = await pool.query(
        `DELETE FROM push_subscriptions
         WHERE updated_at < CURRENT_TIMESTAMP - make_interval(days => $1)`,
        [expiryDays]
      );

      logger.info(`Cleaned up ${result.rowCount} expired push subscriptions (older than ${expiryDays} days)`);
      return result.rowCount || 0;
    } catch (error) {
      logger.error('Failed to cleanup expired subscriptions:', error);
      return 0;
    }
  }

  /**
   * Get push notification statistics
   */
  async getStats(): Promise<{
    totalSubscriptions: number;
    activeSubscriptions: number;
    recentSubscriptions: number;
  }> {
    try {
      const result = await pool.query(`
        SELECT 
          COUNT(*) as total_subscriptions,
          COUNT(CASE WHEN updated_at > CURRENT_TIMESTAMP - INTERVAL '7 days' THEN 1 END) as active_subscriptions,
          COUNT(CASE WHEN created_at > CURRENT_TIMESTAMP - INTERVAL '7 days' THEN 1 END) as recent_subscriptions
        FROM push_subscriptions
      `);

      return {
        totalSubscriptions: parseInt(result.rows[0].total_subscriptions),
        activeSubscriptions: parseInt(result.rows[0].active_subscriptions),
        recentSubscriptions: parseInt(result.rows[0].recent_subscriptions)
      };
    } catch (error) {
      logger.error('Failed to get push notification stats:', error);
      return { totalSubscriptions: 0, activeSubscriptions: 0, recentSubscriptions: 0 };
    }
  }

  /**
   * Get all push subscriptions for a specific user
   */
  async getUserSubscriptions(userId: number, username: string, currentUserAgent?: string): Promise<Array<{
    id: string;
    endpoint: string;
    deviceName: string;
    platform: string;
    userAgent: string;
    createdAt: string;
    lastUsed: string;
    isCurrentDevice: boolean;
  }>> {
    try {
      const result = await pool.query(`
        SELECT 
          endpoint,
          user_agent,
          created_at,
          updated_at,
          CASE 
            WHEN user_agent LIKE '%Chrome%' AND user_agent LIKE '%Mobile%' THEN 'Chrome Mobile'
            WHEN user_agent LIKE '%Chrome%' THEN 'Chrome Desktop'
            WHEN user_agent LIKE '%Firefox%' AND user_agent LIKE '%Mobile%' THEN 'Firefox Mobile'
            WHEN user_agent LIKE '%Firefox%' THEN 'Firefox Desktop'
            WHEN user_agent LIKE '%Safari%' AND user_agent LIKE '%Mobile%' THEN 'Safari Mobile'
            WHEN user_agent LIKE '%Safari%' THEN 'Safari Desktop'
            WHEN user_agent LIKE '%Edge%' THEN 'Microsoft Edge'
            ELSE 'Unknown Browser'
          END as device_name,
          CASE 
            WHEN user_agent LIKE '%Windows%' THEN 'Windows'
            WHEN user_agent LIKE '%Mac%' THEN 'macOS'
            WHEN user_agent LIKE '%Linux%' THEN 'Linux'
            WHEN user_agent LIKE '%Android%' THEN 'Android'
            WHEN user_agent LIKE '%iPhone%' OR user_agent LIKE '%iPad%' THEN 'iOS'
            ELSE 'Unknown OS'
          END as platform
        FROM push_subscriptions 
        WHERE (user_id_int = $1 OR username = $2)
        ORDER BY updated_at DESC
      `, [userId, username]);

      return result.rows.map(row => {
        // Check if this device matches the current user agent
        const isCurrentDevice = currentUserAgent ? this.isCurrentDevice(row.user_agent, currentUserAgent) : false;
        
        return {
          id: Buffer.from(row.endpoint).toString('base64url'), // Encode endpoint as safe ID
          endpoint: row.endpoint,
          deviceName: row.device_name,
          platform: row.platform,
          userAgent: row.user_agent,
          createdAt: row.created_at,
          lastUsed: row.updated_at,
          isCurrentDevice
        };
      });
    } catch (error) {
      logger.error('Failed to get user subscriptions:', error);
      return [];
    }
  }

  /**
   * Check if a stored user agent matches the current user agent
   */
  private isCurrentDevice(storedUserAgent: string, currentUserAgent: string): boolean {
    // Normalize both user agents for comparison
    const normalize = (ua: string) => ua.toLowerCase().replace(/\s+/g, ' ').trim();
    
    const stored = normalize(storedUserAgent);
    const current = normalize(currentUserAgent);
    
    // Direct match
    if (stored === current) {
      return true;
    }
    
    // Extract key identifying features for more flexible matching
    const extractFeatures = (ua: string) => {
      const features = [];
      
      // Browser detection
      if (ua.includes('chrome') && !ua.includes('edge')) features.push('chrome');
      if (ua.includes('firefox')) features.push('firefox');
      if (ua.includes('safari') && !ua.includes('chrome')) features.push('safari');
      if (ua.includes('edge')) features.push('edge');
      
      // OS detection
      if (ua.includes('windows')) features.push('windows');
      if (ua.includes('mac') && !ua.includes('iphone') && !ua.includes('ipad')) features.push('macos');
      if (ua.includes('linux') && !ua.includes('android')) features.push('linux');
      if (ua.includes('android')) features.push('android');
      if (ua.includes('iphone')) features.push('ios', 'mobile');
      if (ua.includes('ipad')) features.push('ios', 'tablet');
      
      // Device type
      if (ua.includes('mobile')) features.push('mobile');
      if (ua.includes('tablet')) features.push('tablet');
      
      return features.sort().join('|');
    };
    
    const storedFeatures = extractFeatures(stored);
    const currentFeatures = extractFeatures(current);
    
    // Consider it the same device if the key features match
    return storedFeatures === currentFeatures && storedFeatures.length > 0;
  }

  /**
   * Remove a specific user's push subscription
   */
  async removeUserSubscription(endpoint: string, userId: number, username: string): Promise<boolean> {
    try {
      const result = await pool.query(`
        DELETE FROM push_subscriptions 
        WHERE endpoint = $1 AND (user_id_int = $2 OR username = $3)
      `, [endpoint, userId, username]);

      logger.info(`Removed ${result.rowCount} user subscription(s)`);
      return result.rowCount! > 0;
    } catch (error) {
      logger.error('Failed to remove user subscription:', error);
      return false;
    }
  }

  /**
   * Send test notification to a specific device
   */
  async sendTestNotificationToDevice(endpoint: string, userId: number, username: string): Promise<boolean> {
    try {
      // First verify the subscription belongs to the user
      const result = await pool.query(`
        SELECT endpoint, p256dh_key, auth_key 
        FROM push_subscriptions 
        WHERE endpoint = $1 AND (user_id_int = $2 OR username = $3)
      `, [endpoint, userId, username]);

      if (result.rows.length === 0) {
        logger.error('Subscription not found or not owned by user');
        return false;
      }

      const subscription = result.rows[0];
      
      // Get content settings
      const iconSetting = await settingsService.getSetting('push_default_icon_url');

      const payload: PushNotificationPayload = {
        title: '🧪 Test Notification',
        body: 'If you can read this, push is working.',
        icon: iconSetting?.value || '/static/images/icons/plex-request-icon.png',
        badge: '/images/plex-request-badge-72.png',
        tag: 'test-notification',
        type: 'request_acknowledgment',
        requireInteraction: false,
        vibrate: [200, 100, 200]
      };
      const normalizedPayload = {
        ...payload,
        url: this.normalizeNotificationUrl(payload.url),
        ...(payload.icon ? { icon: toAppUrl(payload.icon) } : {}),
        ...(payload.badge ? { badge: toAppUrl(payload.badge) } : {})
      };

      // Get VAPID subject for test notifications (use request_acknowledgment type as default)
      const vapidSubject = await this.getVapidSubjectForType('request_acknowledgment');

      // Prepare options with per-message VAPID details if available
      const options: webpush.RequestOptions = {};
      if (vapidSubject && this.vapidKeys) {
        options.vapidDetails = {
          subject: vapidSubject,
          publicKey: this.vapidKeys.publicKey,
          privateKey: this.vapidKeys.privateKey
        };
      }

      // Send to this specific subscription
      await webpush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: subscription.p256dh_key,
            auth: subscription.auth_key
          }
        },
        JSON.stringify(normalizedPayload),
        options
      );

      logger.info('Test notification sent to device');
      return true;
    } catch (error) {
      logger.error('Failed to send test notification to device:', error);
      return false;
    }
  }
}

export default new PushNotificationService();