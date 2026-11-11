/**
 * Newsletter API Routes
 *
 * Admin endpoints for managing newsletter settings, recipients, and sending.
 * Also includes anonymous unsubscribe endpoint for non-app users.
 */

import { Router, Request, Response } from 'express';
import {
  authenticateToken,
  requireAdmin,
  AuthenticatedRequest,
} from '../../../shared/middleware/auth';
import settingsService from '../services/settingsService';
import newsletterService from '../services/newsletterService';
import newsletterRecipientService from '../services/newsletterRecipientService';
import { createServiceLogger } from '../../../utils/logger';
import { escapeHtml } from '../services/emailService';
import { getServerName } from '../services/serverNameService';
import { appPath } from '../../../shared/utils/basePath';

const logger = createServiceLogger('NewsletterAPI');
const router = Router();

// ============================================
// Anonymous Unsubscribe Endpoint (NO AUTH REQUIRED)
// ============================================

/**
 * GET /api/newsletter/unsubscribe/:token
 * Anonymous endpoint - no authentication required
 * Allows users to unsubscribe via link in email footer
 */
router.get('/unsubscribe/:token', async (req: Request, res: Response) => {
  // Never throws: falls back to the last known or default name.
  const serverName = await getServerName();
  try {
    const { token } = req.params;

    // Validate token format (64 hex characters)
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      logger.warn('Invalid unsubscribe token format received');
      return res.status(400).send(getUnsubscribeErrorHtml('Invalid unsubscribe link', serverName));
    }

    const success = await newsletterRecipientService.unsubscribeByToken(token);

    if (success) {
      logger.info('User successfully unsubscribed via token');
      return res.send(getUnsubscribeSuccessHtml(serverName));
    } else {
      logger.warn('Unsubscribe token not found');
      return res.status(404).send(getUnsubscribeErrorHtml('Unsubscribe link not found', serverName));
    }
  } catch (error) {
    logger.error('Error processing unsubscribe:', error);
    return res.status(500).send(getUnsubscribeErrorHtml('An error occurred. Please try again later.', serverName));
  }
});

/**
 * Generate HTML for successful unsubscribe
 */
function getUnsubscribeSuccessHtml(serverName: string): string {
  const name = escapeHtml(serverName);
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Unsubscribed - ${name}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background-color: #1a1a1a;
      color: #ffffff;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      box-sizing: border-box;
    }
    .container {
      text-align: center;
      max-width: 400px;
      background-color: #2d2d2d;
      padding: 40px;
      border-radius: 12px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
    }
    .icon { font-size: 48px; margin-bottom: 20px; }
    h1 { color: #e5a00d; margin: 0 0 16px 0; font-size: 24px; }
    p { color: #cccccc; margin: 0 0 24px 0; line-height: 1.6; }
    .button {
      display: inline-block;
      background-color: #e5a00d;
      color: #ffffff;
      padding: 12px 24px;
      text-decoration: none;
      border-radius: 8px;
      font-weight: 600;
    }
    .button:hover { background-color: #cc8c0c; }
  </style>
</head>
<body>
  <div class="container">
    <div class="icon">✅</div>
    <h1>Successfully Unsubscribed</h1>
    <p>You've been removed from the ${name} newsletter. You won't receive any more newsletter emails.</p>
    <a href="${appPath()}" class="button">Visit ${name}</a>
  </div>
</body>
</html>
  `.trim();
}

/**
 * Generate HTML for unsubscribe error
 */
function getUnsubscribeErrorHtml(message: string, serverName: string): string {
  const name = escapeHtml(serverName);
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Unsubscribe Error - ${name}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background-color: #1a1a1a;
      color: #ffffff;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      box-sizing: border-box;
    }
    .container {
      text-align: center;
      max-width: 400px;
      background-color: #2d2d2d;
      padding: 40px;
      border-radius: 12px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
    }
    .icon { font-size: 48px; margin-bottom: 20px; }
    h1 { color: #ef4444; margin: 0 0 16px 0; font-size: 24px; }
    p { color: #cccccc; margin: 0 0 24px 0; line-height: 1.6; }
    .button {
      display: inline-block;
      background-color: #e5a00d;
      color: #ffffff;
      padding: 12px 24px;
      text-decoration: none;
      border-radius: 8px;
      font-weight: 600;
    }
    .button:hover { background-color: #cc8c0c; }
  </style>
</head>
<body>
  <div class="container">
    <div class="icon">⚠️</div>
    <h1>Unsubscribe Error</h1>
    <p>${message}</p>
    <a href="${appPath()}" class="button">Visit ${name}</a>
  </div>
</body>
</html>
  `.trim();
}

// ============================================
// Settings Endpoints
// ============================================

/**
 * GET /api/newsletter/settings
 * Get all newsletter settings
 */
router.get(
  '/settings',
  authenticateToken,
  requireAdmin,
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      // Get all newsletter-related settings
      const settingKeys = [
        'newsletter_enabled',
        'newsletter_frequency_days',
        'newsletter_lookback_days',
        'newsletter_last_sent_at',
        'newsletter_max_movies',
        'newsletter_max_tv_shows',
        'newsletter_max_highlights',
        'newsletter_highlight_sources',
        'newsletter_subject_template',
      ];

      const settings: Record<string, string | null> = {};

      for (const key of settingKeys) {
        const setting = await settingsService.getSetting(key);
        settings[key] = setting?.value || null;
      }

      // Also get whether newsletter should be sent
      const shouldSend = await newsletterService.shouldSendNewsletter();

      res.json({
        settings,
        shouldSend,
      });
    } catch (error) {
      logger.error('Error fetching newsletter settings:', error);
      res.status(500).json({ error: 'Failed to fetch newsletter settings' });
    }
  }
);

/**
 * PUT /api/newsletter/settings
 * Update newsletter settings
 */
router.put(
  '/settings',
  authenticateToken,
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const updates = req.body;

      // Validate and update each setting
      const allowedSettings = [
        'newsletter_enabled',
        'newsletter_frequency_days',
        'newsletter_lookback_days',
        'newsletter_max_movies',
        'newsletter_max_tv_shows',
        'newsletter_max_highlights',
        'newsletter_highlight_sources',
        'newsletter_subject_template',
      ];

      for (const [key, value] of Object.entries(updates)) {
        if (allowedSettings.includes(key)) {
          await settingsService.updateSetting(key, String(value));
          logger.info(`Updated newsletter setting: ${key}`);
        }
      }

      res.json({ message: 'Newsletter settings updated successfully' });
    } catch (error) {
      logger.error('Error updating newsletter settings:', error);
      res.status(500).json({ error: 'Failed to update newsletter settings' });
    }
  }
);

// ============================================
// Recipient Endpoints
// ============================================

/**
 * GET /api/newsletter/recipients
 * Get all newsletter recipients
 */
router.get(
  '/recipients',
  authenticateToken,
  requireAdmin,
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const recipients = await newsletterRecipientService.getAllRecipients();
      const stats = await newsletterRecipientService.getRecipientStats();

      res.json({
        recipients,
        stats,
      });
    } catch (error) {
      logger.error('Error fetching newsletter recipients:', error);
      res.status(500).json({ error: 'Failed to fetch newsletter recipients' });
    }
  }
);

/**
 * POST /api/newsletter/recipients/sync
 * Sync Plex server users to newsletter recipients
 */
router.post(
  '/recipients/sync',
  authenticateToken,
  requireAdmin,
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await newsletterRecipientService.syncPlexRecipients();

      res.json({
        message: 'Plex users synced successfully',
        ...result,
      });
    } catch (error) {
      logger.error('Error syncing Plex users:', error);
      res.status(500).json({ error: 'Failed to sync Plex users' });
    }
  }
);

/**
 * PUT /api/newsletter/recipients/:id/subscribe
 * Update subscription status for a recipient
 */
router.put(
  '/recipients/:id/subscribe',
  authenticateToken,
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { id } = req.params;
      const { isSubscribed } = req.body;

      if (typeof isSubscribed !== 'boolean') {
        return res.status(400).json({ error: 'isSubscribed must be a boolean' });
      }

      const recipient = await newsletterRecipientService.updateSubscriptionStatus(
        parseInt(id),
        isSubscribed
      );

      if (!recipient) {
        return res.status(404).json({ error: 'Recipient not found' });
      }

      res.json({
        message: `Recipient ${isSubscribed ? 'subscribed' : 'unsubscribed'} successfully`,
        recipient,
      });
    } catch (error) {
      logger.error('Error updating subscription status:', error);
      res.status(500).json({ error: 'Failed to update subscription status' });
    }
  }
);

/**
 * PUT /api/newsletter/recipients/batch-subscribe
 * Batch update subscription status for multiple recipients
 */
router.put(
  '/recipients/batch-subscribe',
  authenticateToken,
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { ids, isSubscribed } = req.body;

      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: 'ids must be a non-empty array' });
      }

      if (typeof isSubscribed !== 'boolean') {
        return res.status(400).json({ error: 'isSubscribed must be a boolean' });
      }

      const updatedCount = await newsletterRecipientService.batchUpdateSubscriptionStatus(
        ids,
        isSubscribed
      );

      res.json({
        message: `${updatedCount} recipients ${isSubscribed ? 'subscribed' : 'unsubscribed'} successfully`,
        updatedCount,
      });
    } catch (error) {
      logger.error('Error batch updating subscription status:', error);
      res.status(500).json({ error: 'Failed to batch update subscription status' });
    }
  }
);

// ============================================
// Send Endpoints
// ============================================

/**
 * POST /api/newsletter/preview
 * Send a preview newsletter to the specified email
 * @param email - Email address to send preview to
 * @param isAppUser - Whether to preview as an app user (true) or non-app-user (false)
 */
router.post(
  '/preview',
  authenticateToken,
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { email, isAppUser = true } = req.body;

      if (!email) {
        return res.status(400).json({ error: 'Email address is required' });
      }

      await newsletterService.sendPreviewEmail(email, isAppUser);

      const previewType = isAppUser ? 'app user' : 'non-app user';
      res.json({
        message: `Preview newsletter (${previewType} version) sent to ${email}`,
      });
    } catch (error) {
      logger.error('Error sending preview newsletter:', error);
      res.status(500).json({ error: 'Failed to send preview newsletter' });
    }
  }
);

/**
 * POST /api/newsletter/send
 * Trigger manual newsletter send
 */
router.post(
  '/send',
  authenticateToken,
  requireAdmin,
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await newsletterService.sendNewsletter();

      res.json({
        message: 'Newsletter sent successfully',
        ...result,
      });
    } catch (error) {
      logger.error('Error sending newsletter:', error);
      res.status(500).json({ error: 'Failed to send newsletter' });
    }
  }
);

/**
 * GET /api/newsletter/content
 * Get generated newsletter content for preview
 */
router.get(
  '/content',
  authenticateToken,
  requireAdmin,
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const content = await newsletterService.generateNewsletterContent();

      res.json(content);
    } catch (error) {
      logger.error('Error generating newsletter content:', error);
      res.status(500).json({ error: 'Failed to generate newsletter content' });
    }
  }
);

// ============================================
// History Endpoints
// ============================================

/**
 * GET /api/newsletter/history
 * Get newsletter send history
 */
router.get(
  '/history',
  authenticateToken,
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 10;
      const history = await newsletterService.getNewsletterHistory(limit);

      res.json({
        history,
        total: history.length,
      });
    } catch (error) {
      logger.error('Error fetching newsletter history:', error);
      res.status(500).json({ error: 'Failed to fetch newsletter history' });
    }
  }
);

export { router as newsletterRouter };
