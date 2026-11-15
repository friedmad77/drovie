/**
 * The seam between request handling and whatever actually fetches media.
 *
 * put.io takes a release an admin picked (`AcquisitionProvider` below). Radarr
 * takes a whole movie once its request is approved (`radarrProvider.ts`,
 * `movieApproval.ts`); Sonarr follows (PLX-221). Request routes never talk to
 * a download system directly. Each request row records the provider that owns
 * it (`requests.acquisition_provider`), so changing the configured provider
 * later never orphans a request that is already in flight.
 */

export type AcquisitionProviderId = 'putio' | 'radarr' | 'sonarr';

/** The two kinds of request row that can be acquired. */
export type AcquisitionContentType = 'movie' | 'episode';

/** A release the admin picked: a magnet link, or a Jackett download link. */
export interface ReleaseChoice {
  url: string;
}

export interface StartDownloadInput {
  requestId: string;
  contentType: AcquisitionContentType;
  release: ReleaseChoice;
}

/** What the route reports back to the client about the download it started. */
export interface DownloadHandle {
  id: number | string;
  status: string;
  progress: number;
}

/**
 * The provider-specific part of the immediate `transfer:progress` broadcast.
 * The route adds `requestId`, `title` and `timestamp`.
 */
export interface DownloadProgressSnapshot {
  transferId: number | string;
  status: string;
  progress: number;
  completionProgress: number | null;
  speed: number;
  eta: number | null;
}

export interface StartDownloadResult {
  /** `already_in_progress`: the provider already had this release and the request was linked to it. */
  outcome: 'started' | 'already_in_progress';
  transfer: DownloadHandle;
  /** Null when the provider has no fresh numbers to show, so nothing should be broadcast. */
  progress: DownloadProgressSnapshot | null;
}

/** The columns a `DELETE FROM requests ... RETURNING` must return for release to work. */
export interface DeletedRequestRow {
  status?: string | null;
  putio_transfer_id?: number | string | null;
  acquisition_provider?: string | null;
  provider_item_id?: string | null;
}

export interface AcquisitionProvider {
  readonly id: AcquisitionProviderId;

  /** Whether the provider has what it needs to start a download. */
  isConfigured(): Promise<boolean>;

  /**
   * Hand the chosen release to the provider, then record on the request row
   * that it is now `acquiring` and owned by this provider.
   *
   * Provider errors are thrown unchanged, so each route keeps its own error
   * responses.
   */
  startDownload(input: StartDownloadInput): Promise<StartDownloadResult>;

  /**
   * Clean up after requests that were just deleted: drop whatever the provider
   * still holds for the in-flight ones. Never throws.
   */
  releaseDeletedRequests(rows: DeletedRequestRow[]): Promise<void>;
}
