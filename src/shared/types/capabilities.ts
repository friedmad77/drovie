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
}

/** A setup-wizard step the owner skipped. Mirrors backend setupReminderService.ts. */
export type SetupReminderItem = 'appUrl' | 'email' | 'downloads' | 'integrations' | 'jackett';
