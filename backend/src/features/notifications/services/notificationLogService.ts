// In-app notification history. Inbox writes are independent of push delivery
// preferences — a user who muted banners still sees the row in-app.

import { pool } from '../../../shared/database/db';
import { sseManager } from '../../../shared/services/sseManager';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('NotificationLog');

export type InboxNotificationType =
  | 'request_acknowledgment'
  | 'media_available'
  | 'request_rejected'
  | 'admin_new_request'
  | 'admin_torrent_available'
  | 'taste_profile_updated'
  | 'admin_health'
  | 'admin_plex_mismatch';

// Wire shape — snake_case to match the rest of the REST API (iOS decodes with
// JSONDecoder.convertFromSnakeCase, web frontend follows the same convention).
export interface InboxNotificationRow {
  id: number;
  type: InboxNotificationType;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  read: boolean;
  read_at: string | null;
  created_at: string;
}

interface RecordArgs {
  userId: number;
  type: InboxNotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

interface RecordForAdminsArgs {
  type: InboxNotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  excludeUserId?: number;
}

function rowToInbox(row: {
  id: number;
  type: string;
  title: string;
  message: string | null;
  data: Record<string, unknown> | null;
  read: boolean;
  read_at: Date | null;
  created_at: Date;
}): InboxNotificationRow {
  return {
    id: row.id,
    type: row.type as InboxNotificationType,
    title: row.title,
    body: row.message ?? '',
    data: row.data,
    read: row.read,
    read_at: row.read_at ? row.read_at.toISOString() : null,
    created_at: row.created_at.toISOString(),
  };
}

// Id fields clients decode as integers. iOS decodes the inbox as one list, so a
// single row with `"request_id": "1098"` empties the whole inbox there (PLX-346):
// the TV-episode available path passed `request.id.toString()` for weeks. This is
// the only writer of inbox rows, so ids are normalized here rather than trusted
// from every caller.
const NUMERIC_ID_KEYS = ['request_id', 'media_id'] as const;

export function normalizeInboxData(data: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(data ?? {}) };
  for (const key of NUMERIC_ID_KEYS) {
    const value = out[key];
    if (value === undefined || value === null || typeof value === 'number') continue;
    const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN;
    if (Number.isSafeInteger(n)) {
      out[key] = n;
    } else {
      // Not an id a client can use; drop it rather than ship a row that breaks decoding.
      delete out[key];
    }
  }
  return out;
}

async function insertOne(args: RecordArgs): Promise<InboxNotificationRow | null> {
  try {
    const result = await pool.query(
      `INSERT INTO notifications (user_id, type, title, message, data)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, type, title, message, data, read,
                 (read_at AT TIME ZONE 'UTC') AS read_at,
                 (created_at AT TIME ZONE 'UTC') AS created_at`,
      [args.userId, args.type, args.title, args.body, JSON.stringify(normalizeInboxData(args.data))]
    );
    if (result.rows.length === 0) return null;
    const row = rowToInbox(result.rows[0]);
    sseManager.broadcastToUser(args.userId, 'notification:new', row);
    return row;
  } catch (err) {
    // Never let an inbox write fail the surrounding push delivery.
    logger.error(`Failed to record inbox notification for user ${args.userId}:`, err);
    return null;
  }
}

export async function record(args: RecordArgs): Promise<InboxNotificationRow | null> {
  return insertOne(args);
}

export async function recordForAdmins(args: RecordForAdminsArgs): Promise<number> {
  try {
    const params: unknown[] = [args.type, args.title, args.body, JSON.stringify(normalizeInboxData(args.data))];
    let adminFilter = 'is_admin = true';
    if (args.excludeUserId !== undefined) {
      params.push(args.excludeUserId);
      adminFilter += ` AND id <> $${params.length}`;
    }
    const result = await pool.query(
      `INSERT INTO notifications (user_id, type, title, message, data)
       SELECT id, $1, $2, $3, $4::jsonb FROM users WHERE ${adminFilter}
       RETURNING id, user_id, type, title, message, data, read,
                 (read_at AT TIME ZONE 'UTC') AS read_at,
                 (created_at AT TIME ZONE 'UTC') AS created_at`,
      params
    );
    for (const raw of result.rows) {
      sseManager.broadcastToUser(raw.user_id, 'notification:new', rowToInbox(raw));
    }
    return result.rowCount ?? 0;
  } catch (err) {
    logger.error('Failed to record admin inbox notifications:', err);
    return 0;
  }
}

export interface ListOptions {
  limit?: number;
  before?: number;
}

export interface InboxListResult {
  items: InboxNotificationRow[];
  unread_count: number;
}

export async function listForUser(userId: number, opts: ListOptions = {}): Promise<InboxListResult> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);

  // Window-function COUNT folds the unread tally into the row scan, so the
  // page + total come back in a single round trip.
  const params: unknown[] = [userId];
  let beforeClause = '';
  if (opts.before !== undefined) {
    params.push(opts.before);
    beforeClause = ` AND id < $${params.length}`;
  }
  params.push(limit);
  const result = await pool.query(
    `SELECT id, type, title, message, data, read,
            (read_at AT TIME ZONE 'UTC') AS read_at,
            (created_at AT TIME ZONE 'UTC') AS created_at,
            COUNT(*) FILTER (WHERE read = false) OVER ()::int AS unread
       FROM notifications
      WHERE user_id = $1${beforeClause}
      ORDER BY id DESC
      LIMIT $${params.length}`,
    params
  );

  return {
    items: result.rows.map(rowToInbox),
    unread_count: result.rows[0] ? Number(result.rows[0].unread) : await unreadCountFor(userId),
  };
}

// The window-function COUNT only appears on returned rows; fall back to a
// dedicated query when the page is empty so the badge updates correctly.
async function unreadCountFor(userId: number): Promise<number> {
  const r = await pool.query<{ n: string }>(
    'SELECT COUNT(*)::text AS n FROM notifications WHERE user_id = $1 AND read = false',
    [userId]
  );
  return parseInt(r.rows[0]?.n ?? '0', 10);
}

export async function markRead(userId: number, id: number): Promise<boolean> {
  const result = await pool.query(
    `UPDATE notifications
        SET read = true, read_at = COALESCE(read_at, NOW())
      WHERE id = $1 AND user_id = $2`,
    [id, userId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function markAllRead(userId: number): Promise<number> {
  const result = await pool.query(
    `UPDATE notifications
        SET read = true, read_at = NOW()
      WHERE user_id = $1 AND read = false`,
    [userId]
  );
  return result.rowCount ?? 0;
}

export async function deleteOne(userId: number, id: number): Promise<boolean> {
  const result = await pool.query(
    'DELETE FROM notifications WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function deleteRead(userId: number): Promise<number> {
  const result = await pool.query(
    'DELETE FROM notifications WHERE user_id = $1 AND read = true',
    [userId]
  );
  return result.rowCount ?? 0;
}

export default {
  record,
  recordForAdmins,
  listForUser,
  markRead,
  markAllRead,
  deleteOne,
  deleteRead,
};
