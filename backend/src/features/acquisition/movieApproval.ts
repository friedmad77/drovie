import { pool } from '../../shared/database/db';
import { sseManager } from '../../shared/services/sseManager';
import { createServiceLogger } from '../../utils/logger';
import settingsService from '../admin/services/settingsService';
import { ArrError } from './arr/arrClient';
import { sendMovieToRadarr, type RadarrClientFactory } from './radarrProvider';

const logger = createServiceLogger('MovieApproval');

/**
 * How a new movie request starts.
 *
 * With put.io (or nothing) as "Download with", requests start `wanted` as
 * they always have and an admin picks a release. With Radarr, a request starts
 * `pending` and waits for an admin, unless the requester is an admin or has
 * auto-approve for movies, in which case it is sent to Radarr straight away.
 */
export interface MovieAdmission {
  status: 'pending' | 'wanted';
  /** Call `approveMovieRequest` right after the insert. */
  autoApprove: boolean;
}

export async function movieRequestAdmission(userId: number | string): Promise<MovieAdmission> {
  const provider = await settingsService.getDownloadProvider('movie');
  if (provider !== 'radarr') return { status: 'wanted', autoApprove: false };

  const { rows } = await pool.query(
    'SELECT is_admin, auto_approve_movies FROM users WHERE id = $1',
    [userId],
  );
  const user = rows[0];
  const autoApprove = user?.is_admin === true || user?.auto_approve_movies === true;
  // Starts pending either way: approval flips it to wanted only once Radarr
  // has the movie, so a Radarr failure leaves it in the approval queue.
  return { status: 'pending', autoApprove };
}

export type MovieApprovalErrorCode = 'not_found' | 'not_pending' | 'not_radarr' | 'radarr_failed';

export class MovieApprovalError extends Error {
  constructor(public readonly code: MovieApprovalErrorCode, message: string, public readonly arrKind?: string) {
    super(message);
    this.name = 'MovieApprovalError';
  }

  get httpStatus(): number {
    switch (this.code) {
      case 'not_found': return 404;
      case 'not_pending': return 409;
      case 'not_radarr': return 409;
      default: return 502;
    }
  }
}

export interface ApprovedMovie {
  requestId: string;
  title: string;
  status: 'wanted';
  radarrMovieId: number;
  alreadyInRadarr: boolean;
}

/**
 * Approve a pending movie request: send it to Radarr, then mark it `wanted`
 * and owned by Radarr. If Radarr fails the request stays `pending` and the
 * error says why, so the admin can fix the setting and approve again.
 */
export async function approveMovieRequest(
  requestId: string | number,
  options: { source?: string; factory?: RadarrClientFactory } = {},
): Promise<ApprovedMovie> {
  const { rows } = await pool.query(
    `SELECT id, tmdb_id, title, status, content_type FROM requests WHERE id = $1`,
    [requestId],
  );
  const request = rows[0];
  if (!request || (request.content_type && request.content_type !== 'movie')) {
    throw new MovieApprovalError('not_found', 'Request not found');
  }
  if (request.status !== 'pending') {
    throw new MovieApprovalError('not_pending', `This request is ${request.status}, not waiting for approval.`);
  }
  if (await settingsService.getDownloadProvider('movie') !== 'radarr') {
    throw new MovieApprovalError('not_radarr', 'Movies don\'t download with Radarr. Set "Download with" for movies to Radarr in Settings first.');
  }

  let sent;
  try {
    sent = await sendMovieToRadarr(Number(request.tmdb_id), options.factory);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Radarr could not add the movie.';
    logger.warn(`Radarr refused "${request.title}" (request ${request.id}): ${message}`);
    throw new MovieApprovalError('radarr_failed', message, error instanceof ArrError ? error.kind : undefined);
  }

  // Guarded on pending so a concurrent approval or decline wins cleanly.
  const updated = await pool.query(
    `UPDATE requests
        SET status = 'wanted',
            acquisition_provider = 'radarr',
            provider_item_id = $2,
            rejection_reason = NULL
      WHERE id = $1 AND status = 'pending'
      RETURNING id`,
    [request.id, String(sent.radarrMovieId)],
  );
  if (updated.rows.length === 0) {
    throw new MovieApprovalError('not_pending', 'This request changed while it was being approved.');
  }

  logger.info(`Sent "${request.title}" to Radarr (movie ${sent.radarrMovieId}${sent.alreadyInRadarr ? ', already in Radarr' : ''})`);
  sseManager.broadcast('request:changed', {
    changeType: 'update',
    requestId: String(request.id),
    contentType: 'movie',
    title: request.title,
    status: 'wanted',
    source: options.source ?? 'Approval',
    timestamp: Date.now(),
  });

  return {
    requestId: String(request.id),
    title: request.title,
    status: 'wanted',
    radarrMovieId: sent.radarrMovieId,
    alreadyInRadarr: sent.alreadyInRadarr,
  };
}
