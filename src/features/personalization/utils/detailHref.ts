import type { ProfileTitleReference } from '../types';
import { appUrl } from '../../../shared/utils/basePath';

export const titleDetailHref = (item: Pick<ProfileTitleReference, 'mediaType' | 'tmdbId'>): string =>
  appUrl(item.mediaType === 'movie' ? `movie/${item.tmdbId}` : `tv/${item.tmdbId}`);
