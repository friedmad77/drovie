/** Counts behind the Home "Requests need you" card. */
export interface QueueCounts {
  approvals: number;
  readyToDownload: number;
}

interface MovieLike {
  status: string;
  torrentAvailability?: { count?: number } | null;
}

interface EpisodeLike {
  status: string;
  torrent_count?: number | null;
}

/**
 * Only what an admin can act on: requests awaiting approval and wanted requests that have a
 * source to download. Requests still waiting for a source, and ones already downloading, are
 * left out: nothing the admin does moves them along. Uses the same "has a source" rule as the
 * Ready to download section of Requests › Queue, so the number matches what the admin finds there.
 */
export function countQueue(movies: MovieLike[], episodes: EpisodeLike[]): QueueCounts {
  const approvals = movies.filter(m => m.status === 'pending').length;
  const movieHasSource = (m: MovieLike) => m.torrentAvailability != null && (m.torrentAvailability.count || 0) > 0;
  const episodeHasSource = (e: EpisodeLike) => e.torrent_count != null && e.torrent_count > 0;

  const readyToDownload =
    movies.filter(m => m.status === 'wanted' && movieHasSource(m)).length +
    episodes.filter(e => e.status === 'wanted' && episodeHasSource(e)).length;

  return { approvals, readyToDownload };
}
