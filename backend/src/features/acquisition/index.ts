import settingsService from '../admin/services/settingsService';
import { putioProvider } from './putioProvider';
import { unmonitorDeletedRadarrRequests } from './radarrProvider';
import { unmonitorDeletedSonarrRequests } from './sonarrProvider';
import type { AcquisitionContentType, AcquisitionProvider, DeletedRequestRow } from './types';

export type * from './types';
export { approveMovieRequest, movieRequestAdmission, MovieApprovalError } from './movieApproval';
export { approveEpisodeRequests, episodeRequestAdmission, EpisodeApprovalError, type ShowApprovalResult } from './tvApproval';
export { assertWithinRequestLimit, getRequestLimitStatus, RequestLimitError, seasonsInEpisodeRequest, REQUEST_LIMIT_SETTING_KEYS, type RequestLimitKind, type RequestLimitStatus } from './requestLimits';
export { autoPickRelease, autoPickNewRequests, isAutoPickEnabled, type AutoPickOutcome } from './putioAutoPick';

/** Thrown when an admin picks a release for a media type that Radarr or Sonarr handles. */
export class ManualDownloadUnavailableError extends Error {
  constructor(public readonly provider: 'radarr' | 'sonarr') {
    super(provider === 'radarr'
      ? 'Movies download with Radarr, so releases are not picked by hand. Change "Download with" in Settings to use put.io.'
      : 'TV downloads with Sonarr, so releases are not picked by hand. Change "Download with" in Settings to use put.io.');
    this.name = 'ManualDownloadUnavailableError';
  }
}

/**
 * The provider that takes a release an admin picked for this media type.
 * Throws `ManualDownloadUnavailableError` when "Download with" is Radarr or
 * Sonarr, which choose releases themselves.
 */
export async function getAcquisitionProvider(contentType: AcquisitionContentType): Promise<AcquisitionProvider> {
  const choice = await settingsService.getDownloadProvider(contentType);
  if (choice === 'radarr' || choice === 'sonarr') throw new ManualDownloadUnavailableError(choice);
  return putioProvider;
}

/**
 * Release what download providers still hold for requests that were just
 * deleted. Every `DELETE FROM requests` path calls this with its RETURNING
 * rows (`status`, `putio_transfer_id`, `acquisition_provider`,
 * `provider_item_id`). Never throws.
 */
export async function releaseDeletedRequests(rows: DeletedRequestRow[]): Promise<void> {
  await Promise.all([
    putioProvider.releaseDeletedRequests(rows),
    unmonitorDeletedRadarrRequests(rows),
    unmonitorDeletedSonarrRequests(rows),
  ]);
}
