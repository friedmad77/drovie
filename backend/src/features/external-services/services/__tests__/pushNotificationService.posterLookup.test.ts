import { pool } from '../../../../shared/database/db';
import pushNotificationService from '../pushNotificationService';

jest.mock('../../../../shared/database/db', () => ({
  pool: { query: jest.fn() }
}));

const mockedQuery = pool.query as unknown as jest.Mock;

describe('getPosterPathByRequestId', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
  });

  it('queries the requests table for movie type', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ poster_path: '/movie.jpg' }] });
    const path = await (pushNotificationService as any).getPosterPathByRequestId(42, 'movie');
    expect(path).toBe('/movie.jpg');
    expect(mockedQuery).toHaveBeenCalledWith(
      expect.stringContaining('FROM requests'),
      [42]
    );
  });

  it('joins requests to tv_shows for tvshow type', async () => {
    // Episode requests store the show poster on tv_shows via show_id, not on
    // the requests row itself.
    mockedQuery.mockResolvedValueOnce({ rows: [{ poster_path: '/show.jpg' }] });
    const path = await (pushNotificationService as any).getPosterPathByRequestId(99, 'tvshow');
    expect(path).toBe('/show.jpg');
    const sql = mockedQuery.mock.calls[0][0] as string;
    expect(sql).toMatch(/FROM\s+requests\s+r/);
    expect(sql).toMatch(/JOIN\s+tv_shows\s+ts/);
    expect(sql).toMatch(/content_type\s*=\s*'episode'/);
    expect(mockedQuery.mock.calls[0][1]).toEqual([99]);
  });

  it('returns null when the request is not found', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const path = await (pushNotificationService as any).getPosterPathByRequestId(1, 'movie');
    expect(path).toBeNull();
  });

  it('returns null when the row has no poster_path', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ poster_path: null }] });
    const path = await (pushNotificationService as any).getPosterPathByRequestId(1, 'movie');
    expect(path).toBeNull();
  });

  it('returns null and does not throw if the query rejects', async () => {
    mockedQuery.mockRejectedValueOnce(new Error('db offline'));
    const path = await (pushNotificationService as any).getPosterPathByRequestId(1, 'movie');
    expect(path).toBeNull();
  });
});
