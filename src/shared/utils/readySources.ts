/**
 * "Has a source to download" for a wanted request: the state the Ready pill marks
 * (PLX-345). Same rule as Requests › Queue › Ready to download (see queueCounts.ts):
 * status wanted and at least one source found. Radarr/Sonarr requests never carry a
 * source count, so they never read as ready here.
 */
export interface ReadySources {
  count: number;
  /** 0-4, rounded average across episodes for a show. */
  healthScore: number;
}

interface MovieLike {
  status: string;
  torrentAvailability?: { count?: number | null; healthScore?: number | null } | null;
}

interface EpisodeLike {
  status: string;
  requestedBy?: string | null;
  tvshow: { id: number | string };
  torrent_count?: number | null;
  torrent_health_score?: number | null;
}

export function movieReadySources(req: MovieLike): ReadySources | null {
  const count = req.torrentAvailability?.count ?? 0;
  if (req.status !== 'wanted' || count <= 0) return null;
  return { count, healthScore: req.torrentAvailability?.healthScore ?? 0 };
}

/**
 * A show-level request is ready when it is wanted and any of the user's own wanted
 * episodes of that show has sources. Counts are summed across those episodes.
 */
export function showReadySources(
  showStatus: string,
  showId: number | string,
  episodes: EpisodeLike[],
  username: string | undefined
): ReadySources | null {
  if (showStatus !== 'wanted' || !username) return null;
  const withSources = episodes.filter(
    e =>
      String(e.tvshow.id) === String(showId) &&
      e.requestedBy === username &&
      e.status === 'wanted' &&
      (e.torrent_count ?? 0) > 0
  );
  if (withSources.length === 0) return null;
  const count = withSources.reduce((sum, e) => sum + (e.torrent_count ?? 0), 0);
  const healthScore = Math.round(
    withSources.reduce((sum, e) => sum + (e.torrent_health_score ?? 0), 0) / withSources.length
  );
  return { count, healthScore };
}
