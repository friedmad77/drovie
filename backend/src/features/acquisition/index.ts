import { putioProvider } from './putioProvider';
import type { AcquisitionContentType, AcquisitionProvider, DeletedRequestRow } from './types';

export type * from './types';

/**
 * The provider that acquires new requests of this kind.
 *
 * put.io is the only provider until Radarr and Sonarr land; this is where the
 * per-media-type provider setting will be read. Async on purpose, so that
 * change doesn't touch every caller.
 */
export async function getAcquisitionProvider(_contentType: AcquisitionContentType): Promise<AcquisitionProvider> {
  return putioProvider;
}

/**
 * Release what download providers still hold for requests that were just
 * deleted. Every `DELETE FROM requests` path calls this with its RETURNING
 * rows (`status`, `putio_transfer_id`). Never throws.
 */
export async function releaseDeletedRequests(rows: DeletedRequestRow[]): Promise<void> {
  await putioProvider.releaseDeletedRequests(rows);
}
