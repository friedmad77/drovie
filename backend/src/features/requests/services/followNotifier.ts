import type { Pool } from 'pg';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('FollowNotifier');

interface MovieFollowTarget {
  tmdb_id: number;
  title: string;
  year?: number;
  ownerId: number;
  requestId: number | string;
}

interface ShowFollowTarget {
  showTmdbId: number;
  title: string;
  year?: number;
  ownerId: number;
  requestId: number | string;
}

// Minimal structural types so this file doesn't import the heavy services.
//
// There is deliberately no inbox service here. `sendMediaAvailableNotification`
// already writes the `media_available` inbox row for whoever `userId` names —
// the follower, on this path — with poster_path, request_id and url attached.
// This fan-out used to write a second row of its own, which duplicated every
// follower's notification and rendered without a poster because that hand-built
// payload carried only media_title/media_type/media_id. Never record here:
// record inside the push service so followers and owners get the same row.
interface PushService {
  sendMediaAvailableNotification(data: {
    mediaTitle: string; mediaType: 'movie' | 'tvshow'; mediaYear?: string;
    mediaId: number; requestId: number | string; userId: number;
  }): Promise<void>;
}

async function fanout(
  pool: Pool,
  contentType: 'movie' | 'show',
  mediaId: number,
  ownerId: number,
  notifyOne: (followerUserId: number) => Promise<void>,
): Promise<void> {
  const followers = await pool.query(
    `SELECT follower_user_id FROM request_follows
     WHERE content_type = $1 AND media_id = $2
       AND available_notified_at IS NULL
       AND follower_user_id <> $3`,
    [contentType, mediaId, ownerId]
  );
  for (const row of followers.rows as Array<{ follower_user_id: number }>) {
    // Stamp available_notified_at only after notifyOne resolves, so a follower
    // stays eligible for the next availability check if delivery throws here.
    // NOTE: the concrete push service swallows-and-logs its own errors and
    // resolves regardless, so in practice a hard delivery failure still stamps the
    // row — same behavior as the owner-notification path. A genuine pool.query
    // failure is what this catch guards against.
    try {
      await notifyOne(row.follower_user_id);
      await pool.query(
        `UPDATE request_follows SET available_notified_at = NOW()
         WHERE content_type = $1 AND media_id = $2 AND follower_user_id = $3`,
        [contentType, mediaId, row.follower_user_id]
      );
    } catch (error) {
      logger.warn(`Failed to notify follower ${row.follower_user_id} for ${contentType} ${mediaId}:`, error);
    }
  }
}

export async function notifyMovieFollowers(
  pool: Pool, target: MovieFollowTarget, push: PushService,
): Promise<void> {
  await fanout(pool, 'movie', target.tmdb_id, target.ownerId, async (userId) => {
    await push.sendMediaAvailableNotification({
      mediaTitle: target.title, mediaType: 'movie', mediaYear: target.year?.toString(),
      mediaId: target.tmdb_id, requestId: target.requestId, userId,
    });
  });
}

export async function notifyShowFollowers(
  pool: Pool, target: ShowFollowTarget, push: PushService,
): Promise<void> {
  await fanout(pool, 'show', target.showTmdbId, target.ownerId, async (userId) => {
    await push.sendMediaAvailableNotification({
      mediaTitle: target.title, mediaType: 'tvshow', mediaYear: target.year?.toString(),
      mediaId: target.showTmdbId, requestId: target.requestId, userId,
    });
  });
}
