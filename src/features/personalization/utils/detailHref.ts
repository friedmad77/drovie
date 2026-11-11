import type { ProfileTitleReference } from '../types';

export const titleDetailHref = (item: Pick<ProfileTitleReference, 'mediaType' | 'tmdbId'>): string =>
  item.mediaType === 'movie' ? `/plex/movie/${item.tmdbId}` : `/plex/tv/${item.tmdbId}`;
