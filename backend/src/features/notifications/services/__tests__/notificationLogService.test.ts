jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() }
}));

jest.mock('../../../../shared/services/sseManager', () => ({
  sseManager: { broadcastToUser: jest.fn() }
}));

import { pool } from '../../../../shared/database/db';
import { sseManager } from '../../../../shared/services/sseManager';
import notificationLogService, { normalizeInboxData } from '../notificationLogService';

const mockedQuery = pool.query as unknown as jest.Mock;
const mockedBroadcast = sseManager.broadcastToUser as unknown as jest.Mock;

const sampleRow = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  type: 'media_available',
  title: '🎬 Movie Available!',
  message: 'Body text',
  data: { requestId: 99 },
  read: false,
  read_at: null,
  created_at: new Date('2026-04-27T12:00:00Z'),
  ...overrides
});

describe('notificationLogService.record', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('inserts a row, broadcasts SSE to the owning user, and returns the row', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [sampleRow()] });

    const row = await notificationLogService.record({
      userId: 42,
      type: 'media_available',
      title: '🎬 Movie Available!',
      body: 'Body text',
      data: { requestId: 99 }
    });

    expect(mockedQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notifications'),
      [42, 'media_available', '🎬 Movie Available!', 'Body text', JSON.stringify({ requestId: 99 })]
    );
    expect(row?.id).toBe(7);
    expect(row?.body).toBe('Body text');
    expect(row?.read).toBe(false);
    expect(row?.created_at).toBe('2026-04-27T12:00:00.000Z');
    expect(mockedBroadcast).toHaveBeenCalledWith(42, 'notification:new', expect.objectContaining({ id: 7 }));
  });

  it('swallows DB errors and never throws so push delivery is unaffected', async () => {
    mockedQuery.mockRejectedValueOnce(new Error('boom'));

    const row = await notificationLogService.record({
      userId: 1,
      type: 'request_acknowledgment',
      title: 't',
      body: 'b'
    });

    expect(row).toBeNull();
    expect(mockedBroadcast).not.toHaveBeenCalled();
  });

  it('serializes empty data as {} so the jsonb column is never null', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [sampleRow({ data: {} })] });
    await notificationLogService.record({
      userId: 1,
      type: 'request_acknowledgment',
      title: 't',
      body: 'b'
    });
    expect(mockedQuery).toHaveBeenCalledWith(
      expect.any(String),
      [1, 'request_acknowledgment', 't', 'b', '{}']
    );
  });
});

describe('notificationLogService.recordForAdmins', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('writes all admin rows in one INSERT...SELECT and broadcasts per admin', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [
        sampleRow({ id: 100, user_id: 1 }),
        sampleRow({ id: 101, user_id: 2 }),
        sampleRow({ id: 102, user_id: 3 }),
      ],
      rowCount: 3,
    });

    const written = await notificationLogService.recordForAdmins({
      type: 'admin_new_request',
      title: 'New request',
      body: 'A user requested something'
    });

    expect(written).toBe(3);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedQuery.mock.calls[0][0]).toContain('INSERT INTO notifications');
    expect(mockedQuery.mock.calls[0][0]).toContain('FROM users WHERE is_admin = true');
    expect(mockedBroadcast).toHaveBeenCalledTimes(3);
    expect(mockedBroadcast.mock.calls.map((c: unknown[]) => c[0]).sort()).toEqual([1, 2, 3]);
  });

  it('passes excludeUserId into the admin filter when provided', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await notificationLogService.recordForAdmins({
      type: 'admin_new_request',
      title: 't',
      body: 'b',
      excludeUserId: 5
    });
    expect(mockedQuery.mock.calls[0][0]).toContain('AND id <> $5');
    expect(mockedQuery.mock.calls[0][1]).toEqual(['admin_new_request', 't', 'b', '{}', 5]);
  });

  it('returns 0 when there are no admins, no broadcasts fired', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const written = await notificationLogService.recordForAdmins({
      type: 'admin_torrent_available',
      title: 't',
      body: 'b'
    });
    expect(written).toBe(0);
    expect(mockedBroadcast).not.toHaveBeenCalled();
  });
});

describe('notificationLogService.listForUser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns paginated items and unread count from one window-function query', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [sampleRow({ id: 11, unread: 4 }), sampleRow({ id: 10, read: true, unread: 4 })],
    });

    const result = await notificationLogService.listForUser(42, { limit: 50 });

    expect(result.items.map(i => i.id)).toEqual([11, 10]);
    expect(result.unread_count).toBe(4);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedQuery.mock.calls[0][1]).toEqual([42, 50]);
    expect(mockedQuery.mock.calls[0][0]).toContain('COUNT(*) FILTER (WHERE read = false) OVER ()');
  });

  it('falls back to a dedicated count query when the page is empty', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ n: '7' }] });
    const result = await notificationLogService.listForUser(42, { limit: 50 });
    expect(result.unread_count).toBe(7);
    expect(mockedQuery.mock.calls[1][0]).toContain('COUNT(*)::text AS n');
  });

  it('uses keyset pagination when "before" is supplied', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ n: '0' }] });
    await notificationLogService.listForUser(42, { before: 100, limit: 25 });
    expect(mockedQuery.mock.calls[0][0]).toContain('AND id < $2');
    expect(mockedQuery.mock.calls[0][1]).toEqual([42, 100, 25]);
  });

  it('clamps limit to 1..200', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ n: '0' }] });
    await notificationLogService.listForUser(1, { limit: 9999 });
    expect(mockedQuery.mock.calls[0][1]).toEqual([1, 200]);
  });
});

describe('notificationLogService.markRead / markAllRead', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('markRead scopes to the owning user', async () => {
    mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
    const ok = await notificationLogService.markRead(42, 7);
    expect(ok).toBe(true);
    expect(mockedQuery).toHaveBeenCalledWith(
      expect.stringContaining('WHERE id = $1 AND user_id = $2'),
      [7, 42]
    );
  });

  it('markRead returns false when no row matched (foreign id)', async () => {
    mockedQuery.mockResolvedValueOnce({ rowCount: 0 });
    expect(await notificationLogService.markRead(42, 999)).toBe(false);
  });

  it('markAllRead returns the number of rows updated', async () => {
    mockedQuery.mockResolvedValueOnce({ rowCount: 12 });
    expect(await notificationLogService.markAllRead(42)).toBe(12);
  });
});

describe('notificationLogService.deleteOne / deleteRead', () => {
  beforeEach(() => jest.clearAllMocks());

  it('deleteOne scopes to the owning user', async () => {
    mockedQuery.mockResolvedValueOnce({ rowCount: 1 });
    const ok = await notificationLogService.deleteOne(42, 7);
    expect(ok).toBe(true);
    expect(mockedQuery).toHaveBeenCalledWith(
      'DELETE FROM notifications WHERE id = $1 AND user_id = $2',
      [7, 42]
    );
  });

  it('deleteOne returns false when no row matched (foreign id)', async () => {
    mockedQuery.mockResolvedValueOnce({ rowCount: 0 });
    expect(await notificationLogService.deleteOne(42, 999)).toBe(false);
  });

  it('deleteRead removes only the caller\'s read rows', async () => {
    mockedQuery.mockResolvedValueOnce({ rowCount: 5 });
    const n = await notificationLogService.deleteRead(42);
    expect(n).toBe(5);
    expect(mockedQuery).toHaveBeenCalledWith(
      'DELETE FROM notifications WHERE user_id = $1 AND read = true',
      [42]
    );
  });
});

describe('notificationLogService id normalization (PLX-346)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores a string request_id as a number, since iOS drops the whole inbox on one bad row', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [sampleRow()] });

    await notificationLogService.record({
      userId: 1,
      type: 'media_available',
      title: 't',
      body: 'b',
      data: { request_id: '1098', media_id: 153312, url: '/tv/153312' },
    });

    const stored = JSON.parse(mockedQuery.mock.calls[0][1][4]);
    expect(stored).toEqual({ request_id: 1098, media_id: 153312, url: '/tv/153312' });
  });

  it('normalizes admin fan-out rows too', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    await notificationLogService.recordForAdmins({
      type: 'admin_new_request',
      title: 't',
      body: 'b',
      data: { request_id: '42', media_id: '7' },
    });

    const stored = JSON.parse(mockedQuery.mock.calls[0][1][3]);
    expect(stored).toEqual({ request_id: 42, media_id: 7 });
  });

  it('drops an id that is not an integer rather than writing a row clients cannot decode', () => {
    expect(normalizeInboxData({ request_id: 'abc', media_id: null, tag: 'x' }))
      .toEqual({ media_id: null, tag: 'x' });
    expect(normalizeInboxData(undefined)).toEqual({});
  });
});
