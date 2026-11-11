import { Router } from 'express';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../../shared/middleware/auth';
import auditLogService from '../services/auditLogService';

import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Audit');
const router = Router();

// Get audit logs with filtering and pagination (admin only)
router.get('/', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      page = 1,
      limit = 50,
      event_type,
      category,
      user_id,
      username,
      start_date,
      end_date,
      search,
      sort_by = 'created_at',
      sort_order = 'DESC'
    } = req.query;

    const pageNum = parseInt(page as string, 10);
    const limitNum = parseInt(limit as string, 10);

    // Validate pagination parameters
    if (isNaN(pageNum) || pageNum < 1) {
      return res.status(400).json({ error: 'Invalid page number' });
    }
    if (isNaN(limitNum) || limitNum < 1 || limitNum > 1000) {
      return res.status(400).json({ error: 'Invalid limit (1-1000)' });
    }

    const filters = {
      event_type: event_type as string,
      category: category as string,
      user_id: user_id ? parseInt(user_id as string, 10) : undefined,
      username: username as string,
      start_date: start_date as string,
      end_date: end_date as string,
      search: search as string,
      sort_by: sort_by as string,
      sort_order: sort_order as string
    };

    const result = await auditLogService.getAuditLogsForAdmin(pageNum, limitNum, filters);
    
    res.json(result);
  } catch (error) {
    logger.error('Error fetching audit logs:', error);
    res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

// Get audit log statistics (admin only)
router.get('/stats', authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { days = 30 } = req.query;
    const daysNum = parseInt(days as string, 10);
    
    if (isNaN(daysNum) || daysNum < 1 || daysNum > 365) {
      return res.status(400).json({ error: 'Invalid days parameter (1-365)' });
    }

    const stats = await auditLogService.getAuditLogStats(daysNum);
    res.json(stats);
  } catch (error) {
    logger.error('Error fetching audit log stats:', error);
    res.status(500).json({ error: 'Failed to fetch audit log statistics' });
  }
});

// Get audit log event types and categories (admin only)
router.get('/metadata', authenticateToken, requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const metadata = await auditLogService.getAuditLogMetadata();
    res.json(metadata);
  } catch (error) {
    logger.error('Error fetching audit log metadata:', error);
    res.status(500).json({ error: 'Failed to fetch audit log metadata' });
  }
});

export default router;
