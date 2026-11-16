// Push Notification API Routes

import express from 'express';
import pushNotificationService from '../services/pushNotificationService';
import apnsService, { isValidDeviceToken } from '../services/apnsService';
import { parseEncryptionKey } from '../services/apnsPayloadCrypto';
import { requireAuth, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Push');
const router = express.Router();

/**
 * GET /api/push/vapid-public-key
 * Get VAPID public key for client registration
 */
router.get('/vapid-public-key', async (_req, res) => {
  try {
    const publicKey = pushNotificationService.getVapidPublicKey();
    
    if (!publicKey) {
      return res.status(503).json({ 
        error: 'Push notifications not configured' 
      });
    }

    res.json({ publicKey });
  } catch (error) {
    logger.error('Error getting VAPID public key:', error);
    res.status(500).json({ 
      error: 'Failed to get VAPID public key' 
    });
  }
});

/**
 * POST /api/push/subscribe
 * Subscribe to push notifications (requires authentication)
 */
router.post('/subscribe', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    // Log incoming push subscription request
    logger.info(`📱 Push subscription request from user ${req.user?.username} (ID: ${req.user?.id})`);

    const { endpoint, keys, userAgent } = req.body;
    const user = req.user!;

    // Enhanced validation for push subscription data
    if (!endpoint || !keys || !keys.p256dh || !keys.auth) {
      logger.info('Push notification subscription failed: invalid data', {
        hasEndpoint: !!endpoint,
        hasKeys: !!keys,
        hasP256dh: !!(keys?.p256dh),
        hasAuth: !!(keys?.auth),
        userId: user.id,
        endpointType: typeof endpoint,
        keysType: typeof keys,
        p256dhType: typeof keys?.p256dh,
        authType: typeof keys?.auth,
        p256dhValue: keys?.p256dh,
        authValue: keys?.auth
      });
      return res.status(400).json({
        error: 'Invalid subscription data',
        message: 'Push notification subscription data is incomplete'
      });
    }

    // Additional validation to ensure keys are not null, undefined, or empty strings
    if (keys.p256dh === null || keys.p256dh === undefined || keys.p256dh === '' ||
        keys.auth === null || keys.auth === undefined || keys.auth === '') {
      logger.info('Push notification subscription failed: null or empty keys', {
        p256dh: keys.p256dh,
        auth: keys.auth,
        p256dhType: typeof keys.p256dh,
        authType: typeof keys.auth,
        userId: user.id
      });
      return res.status(400).json({
        error: 'Invalid encryption keys',
        message: 'Push notification encryption keys cannot be null or empty'
      });
    }

    const subscriptionData = {
      endpoint,
      keys: {
        p256dh: keys.p256dh,
        auth: keys.auth
      },
      userAgent,
      userId: user.id,
      username: user.username
    };

    const success = await pushNotificationService.saveSubscription(subscriptionData);

    if (success) {
      logger.info(`✅ Push subscription saved for ${user.username}`);
      res.json({
        success: true,
        message: 'Successfully subscribed to push notifications'
      });
    } else {
      logger.error('Failed to save push subscription to database', {
        userId: user.id,
        username: user.username
      });
      res.status(500).json({
        error: 'Failed to save subscription',
        message: 'Database error while saving push notification subscription'
      });
    }
  } catch (error) {
    logger.error('Error subscribing to push notifications:', error, {
      userId: req.user?.id,
      username: req.user?.username,
      errorType: error instanceof Error ? error.name : typeof error
    });
    res.status(500).json({
      error: 'Failed to subscribe to push notifications',
      message: 'Internal server error during push notification subscription'
    });
  }
});

/**
 * POST /api/push/unsubscribe
 * Unsubscribe from push notifications
 */
router.post('/unsubscribe', async (req, res) => {
  try {
    const { endpoint } = req.body;

    if (!endpoint) {
      return res.status(400).json({ 
        error: 'Endpoint required' 
      });
    }

    const success = await pushNotificationService.removeSubscription(endpoint);

    if (success) {
      res.json({ 
        success: true, 
        message: 'Successfully unsubscribed from push notifications' 
      });
    } else {
      res.status(500).json({ 
        error: 'Failed to remove subscription' 
      });
    }
  } catch (error) {
    logger.error('Error unsubscribing from push notifications:', error);
    res.status(500).json({ 
      error: 'Failed to unsubscribe from push notifications' 
    });
  }
});

/**
 * POST /api/push/test
 * Send test push notification
 */
router.post('/test', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const { endpoint } = (req.body || {}) as { endpoint?: unknown };

    let success = false;
    if (endpoint !== undefined) {
      if (typeof endpoint !== 'string' || endpoint.trim().length === 0) {
        return res.status(400).json({
          error: 'Invalid endpoint',
          message: 'Endpoint must be a non-empty string'
        });
      }

      // If an endpoint is provided, only allow testing devices owned by the current user
      success = await pushNotificationService.sendTestNotificationToDevice(endpoint, user.id, user.username);
    } else {
      // Default: test notification should only target devices registered to the current user
      success = await pushNotificationService.sendTestNotificationToUser(user.id);
    }

    if (success) {
      res.json({ 
        success: true, 
        message: 'Test notification sent successfully' 
      });
    } else {
      res.status(500).json({ 
        error: 'Failed to send test notification' 
      });
    }
  } catch (error) {
    logger.error('Error sending test push notification:', error);
    res.status(500).json({ 
      error: 'Failed to send test notification' 
    });
  }
});

/**
 * GET /api/push/stats
 * Get push notification statistics
 */
router.get('/stats', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const stats = await pushNotificationService.getStats();
    res.json(stats);
  } catch (error) {
    logger.error('Error getting push notification stats:', error);
    res.status(500).json({ 
      error: 'Failed to get push notification stats' 
    });
  }
});

/**
 * GET /api/push/subscriptions
 * Get user's own push notification subscriptions (requires authentication)
 */
router.get('/subscriptions', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const currentUserAgent = req.get('User-Agent');
    
    const subscriptions = await pushNotificationService.getUserSubscriptions(user.id, user.username, currentUserAgent);
    
    res.json({ 
      success: true,
      subscriptions 
    });
  } catch (error) {
    logger.error('Error getting user subscriptions:', error);
    res.status(500).json({ 
      error: 'Failed to get subscriptions' 
    });
  }
});

/**
 * DELETE /api/push/subscriptions/:endpoint
 * Remove a specific subscription by endpoint (requires authentication)
 */
router.delete('/subscriptions/:endpoint', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { endpoint } = req.params;
    const user = req.user!;
    
    if (!endpoint) {
      return res.status(400).json({ 
        error: 'Endpoint required' 
      });
    }
    
    // Decode the base64-encoded endpoint
    const decodedEndpoint = Buffer.from(endpoint, 'base64url').toString();
    
    const success = await pushNotificationService.removeUserSubscription(decodedEndpoint, user.id, user.username);
    
    if (success) {
      res.json({ 
        success: true, 
        message: 'Subscription removed successfully' 
      });
    } else {
      res.status(404).json({ 
        error: 'Subscription not found or not owned by user' 
      });
    }
  } catch (error) {
    logger.error('Error removing user subscription:', error);
    res.status(500).json({ 
      error: 'Failed to remove subscription' 
    });
  }
});

/**
 * POST /api/push/subscriptions/:endpoint/test
 * Send test notification to a specific device (requires authentication)
 */
router.post('/subscriptions/:endpoint/test', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const { endpoint } = req.params;
    const user = req.user!;
    
    if (!endpoint) {
      return res.status(400).json({ 
        error: 'Endpoint required' 
      });
    }
    
    // Decode the base64-encoded endpoint
    const decodedEndpoint = Buffer.from(endpoint, 'base64url').toString();
    
    const success = await pushNotificationService.sendTestNotificationToDevice(decodedEndpoint, user.id, user.username);
    
    if (success) {
      res.json({ 
        success: true, 
        message: 'Test notification sent successfully' 
      });
    } else {
      res.status(404).json({ 
        error: 'Subscription not found or not owned by user' 
      });
    }
  } catch (error) {
    logger.error('Error sending test notification to device:', error);
    res.status(500).json({ 
      error: 'Failed to send test notification' 
    });
  }
});

/**
 * POST /api/push/cleanup
 * Cleanup expired subscriptions (admin only)
 */
router.post('/cleanup', requireAuth, requireAdmin, async (req, res) => {
  try {
    // Omitted → the service falls back to push_subscription_expiry_days.
    const raw = req.body?.daysOld;
    let daysOld: number | undefined;
    if (raw !== undefined && raw !== null) {
      daysOld = Number(raw);
      if (!Number.isInteger(daysOld) || daysOld < 1 || daysOld > 3650) {
        return res.status(400).json({ error: 'daysOld must be a whole number from 1 to 3650' });
      }
    }

    const cleanedUp = await pushNotificationService.cleanupExpiredSubscriptions(daysOld);
    
    res.json({ 
      success: true, 
      message: `Cleaned up ${cleanedUp} expired subscriptions`,
      cleanedUp 
    });
  } catch (error) {
    logger.error('Error cleaning up expired subscriptions:', error);
    res.status(500).json({ 
      error: 'Failed to cleanup expired subscriptions' 
    });
  }
});

/**
 * GET /api/push/apns/status
 * iOS push readiness and registered device counts (admin only).
 */
router.get('/apns/status', requireAuth, requireAdmin, async (_req, res) => {
  try {
    res.json(await apnsService.getStatus());
  } catch (error) {
    logger.error('Error getting APNs status:', error);
    res.status(500).json({ error: 'Failed to get APNs status' });
  }
});

/**
 * PUT /api/push/apns/relay  { enabled: boolean }
 * Opt in or out of the Drovie push relay (admin only, PLX-240). Only matters on
 * a server without its own Apple key. Returns the new APNs status.
 */
router.put('/apns/relay', requireAuth, requireAdmin, async (req, res) => {
  const { enabled } = req.body ?? {};
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be true or false' });
  }
  try {
    await apnsService.setRelayEnabled(enabled);
    res.json(await apnsService.getStatus());
  } catch (error) {
    logger.error('Error changing the push relay setting:', error);
    res.status(500).json({ error: 'Failed to change the push relay setting' });
  }
});

router.post('/apns/subscribe', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const { deviceToken, bundleId, isProduction, encryptionKey } = req.body || {};

    if (!isValidDeviceToken(deviceToken)) {
      return res.status(400).json({ error: 'Invalid deviceToken (expected hex string)' });
    }
    if (typeof bundleId !== 'string' || bundleId.trim().length === 0) {
      return res.status(400).json({ error: 'Invalid bundleId' });
    }
    if (typeof isProduction !== 'boolean') {
      return res.status(400).json({ error: 'isProduction must be boolean' });
    }
    // Optional: apps that predate the relay (PLX-240) send none.
    if (encryptionKey !== undefined && encryptionKey !== null && !parseEncryptionKey(encryptionKey)) {
      return res.status(400).json({ error: 'encryptionKey must be base64 of 32 bytes' });
    }

    const ok = await apnsService.saveSubscription({
      deviceToken,
      bundleId: bundleId.trim(),
      isProduction,
      userIdInt: user.id,
      username: user.username,
      userAgent: req.get('User-Agent') ?? undefined,
      encryptionKey: encryptionKey ?? null,
    });

    if (ok) {
      logger.info(`📱 APNs subscription saved for ${user.username} (token=${deviceToken.slice(0, 8)}…)`);
      return res.json({ success: true });
    }
    return res.status(500).json({ error: 'Failed to save APNs subscription' });
  } catch (error) {
    logger.error('Error in /apns/subscribe:', error);
    return res.status(500).json({ error: 'Failed to register APNs token' });
  }
});

router.post('/apns/unsubscribe', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const { deviceToken } = req.body || {};
    if (typeof deviceToken !== 'string' || deviceToken.length === 0) {
      return res.status(400).json({ error: 'deviceToken required' });
    }
    const removed = await apnsService.removeSubscription(deviceToken, user.id);
    return res.json({ success: removed });
  } catch (error) {
    logger.error('Error in /apns/unsubscribe:', error);
    return res.status(500).json({ error: 'Failed to remove APNs token' });
  }
});

router.post('/apns/test', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    if (!apnsService.isReady()) {
      return res.status(503).json({ error: 'APNs not configured on the server' });
    }
    const result = await apnsService.sendToUser(user.id, 'notify_on_my_requests', {
      title: 'Drovie test 🎬',
      body: 'If you can read this, push is working.',
      type: 'request_acknowledgment',
      tag: 'apns-test',
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    logger.error('Error in /apns/test:', error);
    return res.status(500).json({ error: 'Failed to send APNs test' });
  }
});

export default router;
