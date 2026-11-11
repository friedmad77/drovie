import { Router } from 'express';
import { authenticateToken, requireAdmin } from '../../../shared/middleware/auth';
import { getActiveReminders, dismissReminder, isReminderItem } from '../services/setupReminderService';
import { getCapabilities } from '../services/capabilitiesService';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('CapabilitiesRoutes');
const router = Router();

/** GET /api/capabilities: which optional integrations are set up (booleans only, any signed-in user). */
router.get('/', authenticateToken, async (_req, res) => {
  try {
    res.json(await getCapabilities());
  } catch (error) {
    logger.error('Failed to read capabilities', error);
    res.status(500).json({ error: 'Failed to read which integrations are set up' });
  }
});

/** GET /api/capabilities/reminders: setup steps the owner skipped that still aren't set up (admin). */
router.get('/reminders', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    res.json({ reminders: await getActiveReminders() });
  } catch (error) {
    logger.error('Failed to read setup reminders', error);
    res.status(500).json({ error: 'Failed to read setup reminders' });
  }
});

/** POST /api/capabilities/reminders/:item/dismiss: stop reminding about a skipped step (admin). */
router.post('/reminders/:item/dismiss', authenticateToken, requireAdmin, async (req, res) => {
  const { item } = req.params;
  if (!isReminderItem(item)) {
    return res.status(400).json({ error: 'Unknown reminder' });
  }
  try {
    await dismissReminder(item);
    res.json({ reminders: await getActiveReminders() });
  } catch (error) {
    logger.error('Failed to dismiss setup reminder', error);
    res.status(500).json({ error: 'Failed to dismiss the reminder' });
  }
});

export default router;
