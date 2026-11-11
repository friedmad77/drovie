import { Router } from 'express';
import { pool } from '../../../shared/database/db';
import { authenticateToken, AuthenticatedRequest } from '../../../shared/middleware/auth';
import { createServiceLogger } from '../../../utils/logger';

const logger = createServiceLogger('Follows');
const router = Router();

type ContentType = 'movie' | 'show';
const isContentType = (v: string): v is ContentType => v === 'movie' || v === 'show';

// SQL fragments that prove "another user already requested this title".
const ELIGIBILITY_SQL: Record<ContentType, string> = {
  movie: `SELECT EXISTS (
            SELECT 1 FROM requests
            WHERE tmdb_id = $1
              AND (content_type IS NULL OR content_type = 'movie')
              AND status <> 'rejected'
              AND archived_at IS NULL
              AND user_id <> $2
          ) AS exists`,
  show: `SELECT EXISTS (
            SELECT 1 FROM requests r
            JOIN tv_shows ts ON r.show_id = ts.id
            WHERE ts.tmdb_id = $1
              AND r.content_type = 'episode'
              AND r.status <> 'rejected'
              AND r.archived_at IS NULL
              AND r.user_id <> $2
          ) AS exists`,
};

async function followerCount(contentType: ContentType, mediaId: number): Promise<number> {
  const r = await pool.query(
    'SELECT COUNT(*)::int AS count FROM request_follows WHERE content_type = $1 AND media_id = $2',
    [contentType, mediaId]
  );
  return Number(r.rows[0]?.count ?? 0);
}

// POST /api/follows/:contentType/:mediaId
router.post('/:contentType/:mediaId', authenticateToken, async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'User not authenticated' });
  const { contentType } = req.params;
  const mediaId = parseInt(req.params.mediaId, 10);
  if (!isContentType(contentType) || Number.isNaN(mediaId)) {
    return res.status(400).json({ error: 'Invalid contentType or mediaId' });
  }
  try {
    const eligible = await pool.query(ELIGIBILITY_SQL[contentType], [mediaId, req.user.id]);
    if (!eligible.rows[0]?.exists) {
      return res.status(409).json({ error: 'No active request by another user to follow' });
    }
    await pool.query(
      `INSERT INTO request_follows (follower_user_id, content_type, media_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (follower_user_id, content_type, media_id) DO NOTHING`,
      [req.user.id, contentType, mediaId]
    );
    return res.json({ following: true, followerCount: await followerCount(contentType, mediaId) });
  } catch (error) {
    logger.error('Error following title:', error);
    return res.status(500).json({ error: 'Failed to follow request' });
  }
});

// DELETE /api/follows/:contentType/:mediaId
router.delete('/:contentType/:mediaId', authenticateToken, async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'User not authenticated' });
  const { contentType } = req.params;
  const mediaId = parseInt(req.params.mediaId, 10);
  if (!isContentType(contentType) || Number.isNaN(mediaId)) {
    return res.status(400).json({ error: 'Invalid contentType or mediaId' });
  }
  try {
    await pool.query(
      'DELETE FROM request_follows WHERE follower_user_id = $1 AND content_type = $2 AND media_id = $3',
      [req.user.id, contentType, mediaId]
    );
    return res.json({ following: false, followerCount: await followerCount(contentType, mediaId) });
  } catch (error) {
    logger.error('Error unfollowing title:', error);
    return res.status(500).json({ error: 'Failed to unfollow request' });
  }
});

// GET /api/follows
router.get('/', authenticateToken, async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'User not authenticated' });
  try {
    const result = await pool.query(
      'SELECT content_type, media_id FROM request_follows WHERE follower_user_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    return res.json(result.rows.map(row => ({ contentType: row.content_type, mediaId: row.media_id })));
  } catch (error) {
    logger.error('Error listing follows:', error);
    return res.status(500).json({ error: 'Failed to list follows' });
  }
});

// GET /api/follows/requests — the caller's followed titles joined to their
// underlying request data, for the "My Requests" tab. Read-only.
router.get('/requests', authenticateToken, async (req: AuthenticatedRequest, res) => {
  if (!req.user) return res.status(401).json({ error: 'User not authenticated' });
  const callerId = req.user.id;
  try {
    // Movies: the canonical request per followed tmdb id — earliest
    // non-rejected, falling back to the earliest request when all are rejected.
    // Shows: aggregate episode-request status per followed show. Both run
    // concurrently (no data dependency), and follower_count is a single grouped
    // join rather than a per-row correlated subquery.
    const moviePromise = pool.query(
      `SELECT DISTINCT ON (r.tmdb_id)
         r.id, r.tmdb_id, r.title, r.overview, r.poster_path, r.backdrop_path,
         to_char(r.release_date, 'YYYY-MM-DD') AS release_date, r.vote_average,
         r.imdb_id, r.status, r.requested_at, u.username,
         r.torrent_count, r.torrent_best_quality, r.torrent_best_seeders,
         r.torrent_health_score, r.torrent_last_checked,
         COALESCE(fc.c, 0) AS follower_count
       FROM request_follows f
       JOIN requests r ON r.tmdb_id = f.media_id
         AND (r.content_type IS NULL OR r.content_type = 'movie')
         AND r.archived_at IS NULL
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN (
         SELECT media_id, COUNT(*) AS c FROM request_follows
         WHERE content_type = 'movie' GROUP BY media_id
       ) fc ON fc.media_id = r.tmdb_id
       WHERE f.follower_user_id = $1 AND f.content_type = 'movie'
       ORDER BY r.tmdb_id, (r.status = 'rejected') ASC, r.requested_at ASC`,
      [callerId]
    );

    // Furthest-along aggregate: a show is as far along as its furthest episode,
    // so a single rejected episode never hides in-progress acquisition. Only an
    // all-rejected show reads as 'rejected'.
    const showPromise = pool.query(
      `SELECT
         ts.id, ts.tmdb_id, ts.show_title, ts.show_overview,
         ts.poster_path, ts.backdrop_path, ts.first_air_date,
         ts.vote_average, ts.imdb_id, ts.content_rating,
         ts.number_of_seasons, ts.number_of_episodes,
         MIN(r.requested_at) AS requested_at,
         (CASE
            WHEN 'available' = ANY(ARRAY_AGG(r.status)) THEN 'available'
            WHEN 'acquiring' = ANY(ARRAY_AGG(r.status)) THEN 'acquiring'
            WHEN 'wanted'    = ANY(ARRAY_AGG(r.status)) THEN 'wanted'
            WHEN 'pending'   = ANY(ARRAY_AGG(r.status)) THEN 'pending'
            ELSE 'rejected'
          END) AS status,
         (SELECT u.username FROM requests r2 JOIN users u ON u.id = r2.user_id
            WHERE r2.show_id = ts.id AND r2.content_type = 'episode'
            ORDER BY r2.requested_at ASC LIMIT 1) AS requested_by,
         COALESCE(fc.c, 0) AS follower_count
       FROM request_follows f
       JOIN tv_shows ts ON ts.tmdb_id = f.media_id
       JOIN requests r ON r.show_id = ts.id
         AND r.content_type = 'episode' AND r.archived_at IS NULL
       LEFT JOIN (
         SELECT media_id, COUNT(*) AS c FROM request_follows
         WHERE content_type = 'show' GROUP BY media_id
       ) fc ON fc.media_id = ts.tmdb_id
       WHERE f.follower_user_id = $1 AND f.content_type = 'show'
       GROUP BY ts.id, fc.c`,
      [callerId]
    );

    const [movieResult, showResult] = await Promise.all([moviePromise, showPromise]);

    const movies = movieResult.rows.map(row => ({
      id: row.id,
      movie: {
        id: row.tmdb_id,
        title: row.title,
        overview: row.overview,
        poster_path: row.poster_path,
        backdrop_path: row.backdrop_path,
        release_date: row.release_date || '',
        vote_average: row.vote_average || 0,
        imdb_id: row.imdb_id,
      },
      requestedBy: row.username || null,
      requestedAt: row.requested_at,
      status: row.status,
      torrentAvailability: (row.torrent_last_checked !== null) ? {
        count: row.torrent_count || 0,
        bestQuality: row.torrent_best_quality,
        bestSeeders: row.torrent_best_seeders || 0,
        healthScore: row.torrent_health_score || 0,
        lastChecked: row.torrent_last_checked,
      } : undefined,
      isFollowedByMe: true,
      followerCount: Number(row.follower_count ?? 0),
    }));

    const shows = showResult.rows.map(row => ({
      id: row.id,
      tvshow: {
        id: row.tmdb_id,
        name: row.show_title,
        overview: row.show_overview,
        poster_path: row.poster_path,
        backdrop_path: row.backdrop_path,
        first_air_date: row.first_air_date,
        vote_average: row.vote_average,
        imdb_id: row.imdb_id,
        content_rating: row.content_rating,
        number_of_seasons: row.number_of_seasons,
        number_of_episodes: row.number_of_episodes,
      },
      requestedBy: row.requested_by || null,
      requestedAt: row.requested_at,
      status: row.status,
      notes: null,
      requestedSeasons: [],
      requestedEpisodes: {},
      isFollowedByMe: true,
      followerCount: Number(row.follower_count ?? 0),
    }));

    return res.json({ movies, shows });
  } catch (error) {
    logger.error('Error fetching followed requests:', error);
    return res.status(500).json({ error: 'Failed to fetch followed requests' });
  }
});

export default router;
