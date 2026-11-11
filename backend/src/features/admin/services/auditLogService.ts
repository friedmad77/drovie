import { pool } from '../../../shared/database/db';
import type { Request } from 'express';
import type Express from 'express';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('AuditLog');

export interface AuditLogEntry {
  id?: string;
  user_id?: number;
  username?: string;
  event_type: AuditEventType;
  event_category: AuditEventCategory;
  event_data?: Record<string, unknown>;
  ip_address?: string;
  user_agent?: string;
  session_id?: string;
  created_at?: Date;
}

export type AuditEventType =
  | 'login'
  | 'logout'
  | 'search'
  | 'movie_view'
  | 'person_view'
  | 'movie_request'
  | 'list_browse'
  | 'settings_change'
  | 'notification_sent'
  | 'streaming_start'
  | 'streaming_end'
  | 'admin_view'
  | 'admin_action';

export type AuditEventCategory =
  | 'authentication'
  | 'search'
  | 'content'
  | 'settings'
  | 'notifications'
  | 'streaming';

export interface AuditLogFilters {
  user_id?: number;
  username?: string;
  event_type?: AuditEventType;
  event_category?: AuditEventCategory;
  start_date?: Date;
  end_date?: Date;
  limit?: number;
  offset?: number;
  sort_by?: 'created_at' | 'username' | 'event_type';
  sort_order?: 'ASC' | 'DESC';
}

class AuditLogService {
  // Convenience method for logging events with req object and separate parameters
  async logEvent(
    req: Request | null, // Express Request or null
    event_type: AuditEventType,
    event_data: Record<string, unknown>,
    user_id?: number
  ): Promise<void> {
    try {
      // Extract user and request context
      let userId = user_id;
      let username: string | undefined;
      let ipAddress: string | undefined;
      let userAgent: string | undefined;
      
      if (req) {
        // Extract user info from JWT token if available
        const authHeader = req.headers?.authorization;
        if (authHeader?.startsWith('Bearer ')) {
          try {
            const token = authHeader.split(' ')[1];
            const decoded = this.verifyJwtToken(token);
            if (decoded) {
              userId = userId || decoded.userId;
              username = decoded.username;
            }
          } catch {
            // Token verification failed, continue without user info
          }
        }
        
        // Extract request context
        ipAddress = req.ip || req.socket?.remoteAddress;
        userAgent = req.get?.('User-Agent');
      }

      const entry: Omit<AuditLogEntry, 'id' | 'created_at'> = {
        user_id: userId,
        username,
        event_type,
        event_category: this.getEventCategory(event_type),
        event_data,
        ip_address: ipAddress,
        user_agent: userAgent,
        session_id: (req as Express.Request & { sessionID?: string })?.sessionID
      };

      await this.logEventDirect(entry);
    } catch (error) {
      logger.error('Failed to log audit event:', error);
    }
  }

  // Helper method to verify JWT token
  private verifyJwtToken(token: string): { userId: number; username: string } | null {
    try {
      // Import JWT here to avoid circular dependencies
       
      const jwt = require('jsonwebtoken');
      const decoded = jwt.verify(token, process.env.JWT_SECRET!) as { userId: number; username: string };
      return {
        userId: decoded.userId,
        username: decoded.username
      };
    } catch {
      return null;
    }
  }

  // Helper method to get event category from event type
  private getEventCategory(event_type: AuditEventType): AuditEventCategory {
    switch (event_type) {
      case 'login':
      case 'logout':
        return 'authentication';
      case 'search':
        return 'search';
      case 'movie_view':
      case 'person_view':
      case 'movie_request':
      case 'list_browse':
        return 'content';
      case 'settings_change':
      case 'admin_view':
      case 'admin_action':
        return 'settings';
      case 'notification_sent':
        return 'notifications';
      case 'streaming_start':
      case 'streaming_end':
        return 'streaming';
      default:
        return 'content';
    }
  }

  // Direct method for logging with full entry object
  async logEventDirect(entry: Omit<AuditLogEntry, 'id' | 'created_at'>): Promise<void> {
    try {
      // Check if audit logging is enabled
      const settingsResult = await pool.query(
        'SELECT value FROM settings WHERE key = $1',
        ['audit_logging_enabled']
      );

      if (settingsResult.rows.length === 0 || settingsResult.rows[0].value !== 'true') {
        return; // Audit logging disabled
      }

      // If we have user_id but no username, look up the username from users table
      let username = entry.username;
      if (entry.user_id && !username) {
        try {
          const userResult = await pool.query(
            'SELECT username FROM users WHERE id = $1',
            [entry.user_id]
          );
          if (userResult.rows.length > 0) {
            username = userResult.rows[0].username;
          }
        } catch (userLookupError) {
          logger.error('Failed to lookup username for user_id:', entry.user_id, userLookupError);
        }
      }

      // Check if IP tracking is enabled
      const ipTrackingResult = await pool.query(
        'SELECT value FROM settings WHERE key = $1',
        ['audit_track_ip_addresses']
      );

      const ipTrackingEnabled = ipTrackingResult.rows.length > 0 &&
        ipTrackingResult.rows[0].value === 'true';

      await pool.query(`
        INSERT INTO user_audit_logs 
        (user_id, username, event_type, event_category, event_data, ip_address, user_agent, session_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        entry.user_id,
        username, 
        entry.event_type,
        entry.event_category,
        entry.event_data ? JSON.stringify(entry.event_data) : null,
        ipTrackingEnabled ? entry.ip_address : null,
        entry.user_agent,
        entry.session_id
      ]);
    } catch (error) {
      // Don't throw errors for audit logging failures to avoid breaking main functionality
      logger.error('Failed to log audit event:', error);
    }
  }

  async getAuditLogCount(filters: AuditLogFilters = {}): Promise<number> {
    const {
      user_id,
      username,
      event_type,
      event_category,
      start_date,
      end_date
    } = filters;

    let whereClause = '1=1';
    const params: unknown[] = [];

    if (user_id) {
      params.push(user_id);
      whereClause += ` AND user_id = $${params.length}`;
    }

    if (username) {
      params.push(`%${username}%`);
      whereClause += ` AND username ILIKE $${params.length}`;
    }

    if (event_type) {
      params.push(event_type);
      whereClause += ` AND event_type = $${params.length}`;
    }

    if (event_category) {
      params.push(event_category);
      whereClause += ` AND event_category = $${params.length}`;
    }

    if (start_date) {
      params.push(start_date);
      whereClause += ` AND created_at >= $${params.length}`;
    }

    if (end_date) {
      params.push(end_date);
      whereClause += ` AND created_at <= $${params.length}`;
    }

    const result = await pool.query(`
      SELECT COUNT(*) as count 
      FROM user_audit_logs 
      WHERE ${whereClause}
    `, params);

    return parseInt(result.rows[0].count);
  }

  async cleanupOldLogs(): Promise<void> {
    try {
      // Get retention setting
      const retentionResult = await pool.query(
        'SELECT value FROM settings WHERE key = $1',
        ['audit_data_retention_days']
      );

      if (retentionResult.rows.length === 0) {
        return; // No retention policy set
      }

      const retentionDays = parseInt(retentionResult.rows[0].value);
      if (retentionDays === 0) {
        return; // Retention disabled (keep forever)
      }

      // Use parameterized query to prevent SQL injection
      await pool.query(
        `DELETE FROM user_audit_logs WHERE created_at < NOW() - INTERVAL '1 day' * $1`,
        [retentionDays]
      );
    } catch (error) {
      logger.error('Failed to cleanup old audit logs:', error);
    }
  }

  // Helper method to extract request context for logging
  extractRequestContext(req: Request): Pick<AuditLogEntry, 'ip_address' | 'user_agent' | 'session_id'> {
    return {
      ip_address: req.ip || req.socket.remoteAddress || undefined,
      user_agent: req.get('User-Agent') || undefined,
      session_id: (req as Express.Request & { sessionID?: string }).sessionID || undefined
    };
  }

  // Get audit logs with pagination and filtering for admin UI
  async getAuditLogsForAdmin(page: number = 1, limit: number = 50, filters: Record<string, unknown> = {}): Promise<{
    logs: AuditLogEntry[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    try {
      const offset = (page - 1) * limit;
      
      // Build WHERE clause
      let whereClause = '1=1';
      const params: unknown[] = [];
      
      if (filters.event_type) {
        params.push(filters.event_type);
        whereClause += ` AND event_type = $${params.length}`;
      }
      
      if (filters.category) {
        params.push(filters.category);
        whereClause += ` AND event_category = $${params.length}`;
      }
      
      if (filters.user_id) {
        params.push(filters.user_id);
        whereClause += ` AND user_id = $${params.length}`;
      }
      
      if (filters.username) {
        params.push(`%${filters.username}%`);
        whereClause += ` AND username ILIKE $${params.length}`;
      }
      
      if (filters.start_date) {
        params.push(filters.start_date);
        whereClause += ` AND created_at >= $${params.length}`;
      }
      
      if (filters.end_date) {
        params.push(filters.end_date);
        whereClause += ` AND created_at <= $${params.length}`;
      }
      
      if (filters.search) {
        params.push(`%${filters.search}%`);
        whereClause += ` AND (username ILIKE $${params.length} OR event_data::text ILIKE $${params.length})`;
        params.push(`%${filters.search}%`); // Add it twice since we use it twice
      }
      
      // Validate and set sorting
      const allowedSortColumns = ['created_at', 'username', 'event_type', 'event_category'];
      const sortColumn = allowedSortColumns.includes(filters.sort_by as string) ? filters.sort_by as string : 'created_at';
      const sortDirection = filters.sort_order === 'ASC' ? 'ASC' : 'DESC';
      
      // Get total count
      const countResult = await pool.query(`
        SELECT COUNT(*) as count 
        FROM user_audit_logs 
        WHERE ${whereClause}
      `, params);
      
      const total = parseInt(countResult.rows[0].count);
      
      // Get paginated results
      params.push(limit);
      const limitClause = `LIMIT $${params.length}`;
      params.push(offset);
      const offsetClause = `OFFSET $${params.length}`;
      
      const result = await pool.query(`
        SELECT 
          id,
          user_id,
          username,
          event_type,
          event_category,
          event_data,
          ip_address,
          user_agent,
          session_id,
          created_at
        FROM user_audit_logs 
        WHERE ${whereClause}
        ORDER BY ${sortColumn} ${sortDirection}
        ${limitClause} ${offsetClause}
      `, params);
      
      return {
        logs: result.rows,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      };
    } catch (error) {
      logger.error('Failed to get audit logs:', error);
      throw error;
    }
  }

  // Get audit log statistics for admin dashboard
  async getAuditLogStats(days: number = 30): Promise<{
    totalEvents: number;
    eventsByType: Record<string, number>;
    eventsByCategory: Record<string, number>;
    topUsers: Array<{ username: string; count: number }>;
    recentActivity: number;
  }> {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);
      
      // Get total events
      const totalResult = await pool.query(`
        SELECT COUNT(*) as count 
        FROM user_audit_logs 
        WHERE created_at >= $1
      `, [startDate.toISOString()]);
      
      // Get events by type
      const typeResult = await pool.query(`
        SELECT event_type, COUNT(*) as count
        FROM user_audit_logs 
        WHERE created_at >= $1
        GROUP BY event_type
        ORDER BY count DESC
      `, [startDate.toISOString()]);
      
      // Get events by category
      const categoryResult = await pool.query(`
        SELECT event_category, COUNT(*) as count
        FROM user_audit_logs 
        WHERE created_at >= $1
        GROUP BY event_category
        ORDER BY count DESC
      `, [startDate.toISOString()]);
      
      // Get top users
      const usersResult = await pool.query(`
        SELECT username, COUNT(*) as count
        FROM user_audit_logs 
        WHERE created_at >= $1 AND username IS NOT NULL
        GROUP BY username
        ORDER BY count DESC
        LIMIT 10
      `, [startDate.toISOString()]);
      
      // Get recent activity (last 24 hours)
      const recentDate = new Date();
      recentDate.setDate(recentDate.getDate() - 1);
      const recentResult = await pool.query(`
        SELECT COUNT(*) as count 
        FROM user_audit_logs 
        WHERE created_at >= $1
      `, [recentDate.toISOString()]);
      
      return {
        totalEvents: parseInt(totalResult.rows[0].count),
        eventsByType: typeResult.rows.reduce((acc: Record<string, number>, row) => {
          acc[row.event_type] = parseInt(row.count);
          return acc;
        }, {}),
        eventsByCategory: categoryResult.rows.reduce((acc: Record<string, number>, row) => {
          acc[row.event_category] = parseInt(row.count);
          return acc;
        }, {}),
        topUsers: usersResult.rows.map(row => ({
          username: row.username,
          count: parseInt(row.count)
        })),
        recentActivity: parseInt(recentResult.rows[0].count)
      };
    } catch (error) {
      logger.error('Failed to get audit log stats:', error);
      throw error;
    }
  }

  // Get metadata for filter dropdowns
  async getAuditLogMetadata(): Promise<{
    eventTypes: string[];
    categories: string[];
    users: Array<{ id: number; username: string }>;
  }> {
    try {
      // Get distinct event types
      const typesResult = await pool.query(`
        SELECT DISTINCT event_type
        FROM user_audit_logs 
        WHERE event_type IS NOT NULL
        ORDER BY event_type
      `);
      
      // Get distinct categories
      const categoriesResult = await pool.query(`
        SELECT DISTINCT event_category
        FROM user_audit_logs 
        WHERE event_category IS NOT NULL
        ORDER BY event_category
      `);
      
      // Get users who have audit log entries
      const usersResult = await pool.query(`
        SELECT DISTINCT user_id, username
        FROM user_audit_logs 
        WHERE user_id IS NOT NULL AND username IS NOT NULL
        ORDER BY username
      `);
      
      return {
        eventTypes: typesResult.rows.map(row => row.event_type),
        categories: categoriesResult.rows.map(row => row.event_category),
        users: usersResult.rows.map(row => ({
          id: row.user_id,
          username: row.username
        }))
      };
    } catch (error) {
      logger.error('Failed to get audit log metadata:', error);
      throw error;
    }
  }
}

export default new AuditLogService();