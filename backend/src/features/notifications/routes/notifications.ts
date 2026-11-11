// /api/notifications — in-app notification inbox.
//
// All routes are scoped to the authenticated user. There is no delete endpoint;
// history is permanent. Read state is the only mutation.

import express, { Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';
import notificationLogService from '../services/notificationLogService';

const logger = createServiceLogger('NotificationsRoute');
const router = express.Router();

router.get('/', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : undefined;
    const before = req.query.before ? parseInt(String(req.query.before), 10) : undefined;
    const result = await notificationLogService.listForUser(userId, {
      limit: Number.isFinite(limit) ? limit : undefined,
      before: Number.isFinite(before) ? before : undefined,
    });
    res.json(result);
  } catch (err) {
    logger.error('Failed to list notifications:', err);
    res.status(500).json({ error: 'Failed to list notifications' });
  }
});

router.post('/:id/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid notification id' });
    }
    await notificationLogService.markRead(req.user!.id, id);
    // Always JSON (not 204), even on no-op idempotent writes — the iOS
    // APIClient decodes every response with JSONDecoder, and an empty body
    // throws regardless of status, masquerading as a failure.
    res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to mark notification read:', err);
    res.status(500).json({ error: 'Failed to mark notification read' });
  }
});

router.post('/read-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = await notificationLogService.markAllRead(req.user!.id);
    res.json({ updated });
  } catch (err) {
    logger.error('Failed to mark all notifications read:', err);
    res.status(500).json({ error: 'Failed to mark all notifications read' });
  }
});

router.delete('/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const deleted = await notificationLogService.deleteRead(req.user!.id);
    res.json({ deleted });
  } catch (err) {
    logger.error('Failed to delete read notifications:', err);
    res.status(500).json({ error: 'Failed to delete read notifications' });
  }
});

router.delete('/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid notification id' });
    }
    await notificationLogService.deleteOne(req.user!.id, id);
    res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to delete notification:', err);
    res.status(500).json({ error: 'Failed to delete notification' });
  }
});

export default router;
