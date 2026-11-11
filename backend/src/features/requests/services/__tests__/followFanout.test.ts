/// <reference types="jest" />

// The fan-out must not write inbox rows itself — `sendMediaAvailableNotification`
// already records one per recipient, with poster_path/request_id/url attached.
// Mocking the module here catches a reintroduced direct import: the fan-out
// signature no longer accepts an inbox service, so a direct import is the only
// way back to the duplicate, poster-less follower row this replaced.
jest.mock('../../../notifications/services/notificationLogService', () => ({
  __esModule: true,
  default: { record: jest.fn(), recordForAdmins: jest.fn() },
}));

import { notifyMovieFollowers, notifyShowFollowers } from '../followNotifier';
import notificationLogService from '../../../notifications/services/notificationLogService';

const mockedRecord = (notificationLogService as unknown as { record: jest.Mock }).record;

describe('notifyMovieFollowers', () => {
  const makePool = (followers: Array<{ follower_user_id: number }>) => ({
    query: jest.fn()
      .mockResolvedValueOnce({ rows: followers })   // select followers
      .mockResolvedValue({ rows: [] }),             // stamp updates
  });

  it('notifies each follower once and stamps available_notified_at', async () => {
    const pool = makePool([{ follower_user_id: 7 }, { follower_user_id: 9 }]);
    const push = jest.fn().mockResolvedValue(undefined);

    await notifyMovieFollowers(
      pool as never,
      { tmdb_id: 550, title: 'Fight Club', year: 1999, ownerId: 42, requestId: 1234 },
      { sendMediaAvailableNotification: push } as never,
    );

    expect(push).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledWith(expect.objectContaining({
      mediaTitle: 'Fight Club', mediaType: 'movie', mediaId: 550, userId: 7,
    }));
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ requestId: 1234 }));
    // The fan-out must NOT write its own inbox row: sendMediaAvailableNotification
    // already persists a complete one (poster_path, request_id, url) for whoever
    // `userId` names — here, the follower. A second write here duplicated every
    // follower's row and the copy it wrote carried no poster.
    expect(mockedRecord).not.toHaveBeenCalled();
    // First query selects followers excluding the owner and already-notified rows.
    const selectSql = pool.query.mock.calls[0][0] as string;
    expect(selectSql).toMatch(/FROM request_follows/i);
    expect(selectSql).toMatch(/available_notified_at IS NULL/i);
    expect(selectSql).toMatch(/follower_user_id <> /i);
    // A stamp update runs per follower.
    const stampCalls = pool.query.mock.calls.filter(c => /UPDATE request_follows/i.test(c[0]));
    expect(stampCalls).toHaveLength(2);
  });

  it('continues to the next follower and does not stamp one whose notify throws', async () => {
    const pool = makePool([{ follower_user_id: 7 }, { follower_user_id: 9 }]);
    const push = jest.fn()
      .mockRejectedValueOnce(new Error('push failed'))
      .mockResolvedValue(undefined);

    await notifyMovieFollowers(
      pool as never,
      { tmdb_id: 550, title: 'Fight Club', year: 1999, ownerId: 42, requestId: 1234 },
      { sendMediaAvailableNotification: push } as never,
    );

    // Both followers were attempted.
    expect(push).toHaveBeenCalledTimes(2);
    // The second follower (id 9) was reached.
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ userId: 9 }));
    // Only one stamp UPDATE ran — only for the follower whose notify succeeded.
    const stampCalls = pool.query.mock.calls.filter((c: unknown[]) =>
      /UPDATE request_follows/i.test(c[0] as string)
    );
    expect(stampCalls).toHaveLength(1);
    expect(stampCalls[0][1]).toEqual(['movie', 550, 9]);
  });

  it('does nothing when there are no followers', async () => {
    const pool = { query: jest.fn().mockResolvedValueOnce({ rows: [] }) };
    const push = jest.fn();
    await notifyMovieFollowers(
      pool as never,
      { tmdb_id: 550, title: 'Fight Club', year: 1999, ownerId: 42, requestId: 1234 },
      { sendMediaAvailableNotification: push } as never,
    );
    expect(push).not.toHaveBeenCalled();
  });
});

describe('notifyShowFollowers', () => {
  it('notifies show followers once with tvshow media type', async () => {
    const pool = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ follower_user_id: 5 }] })
        .mockResolvedValue({ rows: [] }),
    };
    const push = jest.fn().mockResolvedValue(undefined);

    await notifyShowFollowers(
      pool as never,
      { showTmdbId: 1399, title: 'Game of Thrones', year: 2011, ownerId: 42, requestId: 88 },
      { sendMediaAvailableNotification: push } as never,
    );

    expect(push).toHaveBeenCalledWith(expect.objectContaining({
      mediaType: 'tvshow', mediaId: 1399, userId: 5,
    }));
    const selectSql = pool.query.mock.calls[0][0] as string;
    expect(selectSql).toMatch(/content_type = \$1/i);
    expect(pool.query.mock.calls[0][1]).toEqual(['show', 1399, 42]);
  });
});
