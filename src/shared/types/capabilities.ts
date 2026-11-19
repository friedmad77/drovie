/**
 * Which optional integrations the server has set up. Mirrors
 * backend/src/features/setup/services/capabilitiesService.ts.
 */
export interface Capabilities {
  /** Jackett: torrent search and the "is this findable?" check on new requests. */
  torrentSearch: boolean;
  /** put.io: sending a torrent to download. */
  downloads: boolean;
  /** OMDb: Rotten Tomatoes and IMDb ratings. */
  ratings: boolean;
  /** Fanart.tv: logos and extra artwork. */
  artwork: boolean;
  /** Trakt: Trakt lists and recommendations. */
  trakt: boolean;
  /** Anthropic: written taste-profile summaries. */
  aiSummaries: boolean;
  /** Scheduled Plex library sync. */
  plexSync: boolean;
  /** An email provider. */
  email: boolean;
  /**
   * "Download with" per media type. Optional: older servers don't send it.
   * Radarr and Sonarr search their own indexers, so a request they handle needs
   * no Jackett check.
   */
  downloadWith?: { movies: 'radarr' | 'putio' | 'none'; tv: 'sonarr' | 'putio' | 'none' };
}

/** Which "Download with" choice a request falls under. */
export type RequestMediaType = 'movie' | 'tv';

/** 'radarr' or 'sonarr' when that app downloads this media type, else null. */
export function arrHandling(caps: Capabilities | null | undefined, mediaType: RequestMediaType): 'radarr' | 'sonarr' | null {
  const provider = mediaType === 'tv' ? caps?.downloadWith?.tv : caps?.downloadWith?.movies;
  return provider === 'radarr' || provider === 'sonarr' ? provider : null;
}

/** A setup-wizard step the owner skipped. Mirrors backend setupReminderService.ts. */
export type SetupReminderItem = 'appUrl' | 'email' | 'downloads' | 'integrations' | 'jackett';
