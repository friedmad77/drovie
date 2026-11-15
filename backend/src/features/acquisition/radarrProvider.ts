import { pool } from '../../shared/database/db';
import { createServiceLogger } from '../../utils/logger';
import settingsService from '../admin/services/settingsService';
import { ArrClient, ArrError, type RadarrMovie, type RadarrQueueItem } from './arr/arrClient';
import type { DeletedRequestRow } from './types';

const logger = createServiceLogger('RadarrProvider');

/** Builds the client from saved settings. Replaceable in tests. */
export type RadarrClientFactory = (url: string, apiKey: string) => ArrClient;

export const defaultRadarrFactory: RadarrClientFactory = (url, apiKey) => new ArrClient('radarr', { url, apiKey });

export interface SentToRadarr {
  radarrMovieId: number;
  /** The movie was already in Radarr; Drovie made sure it is monitored and searched. */
  alreadyInRadarr: boolean;
}

export async function radarrClient(factory: RadarrClientFactory) {
  const config = await settingsService.getArrConfig('radarr');
  const client = factory(config.url ?? '', config.apiKey ?? '');
  return { client, config };
}

/**
 * Hand one movie to Radarr: add it monitored and searching, or, if Radarr
 * already has it, make sure it is monitored and search again unless the file
 * is already there. Throws `ArrError` with an admin-readable message.
 */
export async function sendMovieToRadarr(tmdbId: number, factory: RadarrClientFactory = defaultRadarrFactory): Promise<SentToRadarr> {
  const { client, config } = await radarrClient(factory);
  if (config.qualityProfileId === null || !config.rootFolder) {
    throw new ArrError('not_configured', 'Choose a quality profile and root folder for Radarr in Settings → Download client first.');
  }

  const existing = await client.findMovieByTmdbId(tmdbId);
  if (existing && typeof existing.id === 'number') {
    if (!existing.monitored) {
      await client.updateMovie({ ...existing, monitored: true });
    }
    if (!existing.hasFile) {
      await client.searchMovies([existing.id]);
    }
    return { radarrMovieId: existing.id, alreadyInRadarr: true };
  }

  const lookup = await client.lookupMovieByTmdbId(tmdbId);
  const added: RadarrMovie = await client.addMovie(lookup, {
    qualityProfileId: config.qualityProfileId,
    rootFolderPath: config.rootFolder,
    minimumAvailability: config.minimumAvailability,
    tags: config.tags,
  });
  if (typeof added?.id !== 'number') {
    throw new ArrError('bad_response', 'Radarr accepted the movie but did not return its id.');
  }
  return { radarrMovieId: added.id, alreadyInRadarr: false };
}

/**
 * Stop Radarr looking for movies whose requests were deleted, and cancel any
 * download of them still in Radarr's queue. Only movies Drovie put there are
 * touched, and files are never deleted: unmonitoring leaves anything already
 * imported in place. Never throws.
 */
export async function unmonitorDeletedRadarrRequests(rows: DeletedRequestRow[], factory: RadarrClientFactory = defaultRadarrFactory): Promise<void> {
  const ids = rows
    .filter(row => row.acquisition_provider === 'radarr' && row.status !== 'available')
    .map(row => Number.parseInt(String(row.provider_item_id ?? ''), 10))
    .filter(id => Number.isFinite(id));
  if (ids.length === 0) return;

  let client: ArrClient;
  try {
    ({ client } = await radarrClient(factory));
  } catch (error) {
    logger.warn(`Couldn't unmonitor ${ids.length} deleted request(s) in Radarr: ${(error as Error).message}`);
    return;
  }

  // Fetched once, on the first movie that needs it.
  let queue: RadarrQueueItem[] | null = null;
  const loadQueue = async (): Promise<RadarrQueueItem[]> => {
    if (queue === null) {
      try {
        queue = await client.getQueue();
      } catch (error) {
        logger.warn(`Couldn't read Radarr's queue to cancel downloads: ${(error as Error).message}`);
        queue = [];
      }
    }
    return queue;
  };

  for (const id of new Set(ids)) {
    try {
      // Another live request for the same movie keeps it monitored.
      const stillWanted = await pool.query(
        `SELECT 1 FROM requests WHERE acquisition_provider = 'radarr' AND provider_item_id = $1 LIMIT 1`,
        [String(id)],
      );
      if (stillWanted.rows.length > 0) continue;
      const movie = await client.getMovie(id);
      if (movie?.monitored) {
        await client.updateMovie({ ...movie, monitored: false });
        logger.info(`Unmonitored "${movie.title}" in Radarr after its request was deleted`);
      }
      // A download already under way would still import, so stop it too.
      for (const item of (await loadQueue()).filter(q => q.movieId === id)) {
        try {
          await client.removeQueueItem(item.id);
          logger.info(`Removed "${item.title ?? movie.title}" from Radarr's queue after its request was deleted`);
        } catch (error) {
          logger.warn(`Couldn't remove Radarr queue item ${item.id}: ${(error as Error).message}`);
        }
      }
    } catch (error) {
      if (error instanceof ArrError && error.kind === 'not_found') continue;
      logger.warn(`Couldn't unmonitor Radarr movie ${id}: ${(error as Error).message}`);
    }
  }
}
