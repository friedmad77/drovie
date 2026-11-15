import { Setting } from '../../../shared/types/settings';

/** "Download with" (PLX-220): what downloads approved requests of each media type. */
export type MovieDownloadProvider = 'radarr' | 'putio' | 'none';
export type TvDownloadProvider = 'sonarr' | 'putio' | 'none';

export interface DownloadProviders {
  movies: MovieDownloadProvider;
  tv: TvDownloadProvider;
}

export const DOWNLOAD_PROVIDER_KEYS = {
  movies: 'download_provider_movies',
  tv: 'download_provider_tv',
} as const;

/** The current "Download with" choices, unsaved edits first. */
export function readDownloadProviders(settings: Setting[], formData: Record<string, string>): DownloadProviders {
  const read = (key: string, allowed: readonly string[], fallback: string): string => {
    const raw = formData[key] ?? settings.find(s => s.key === key)?.value ?? '';
    return allowed.includes(raw) ? raw : fallback;
  };
  return {
    movies: read(DOWNLOAD_PROVIDER_KEYS.movies, ['radarr', 'putio', 'none'], 'none') as MovieDownloadProvider,
    tv: read(DOWNLOAD_PROVIDER_KEYS.tv, ['sonarr', 'putio', 'none'], 'none') as TvDownloadProvider,
  };
}

/** "movies", "TV", "movies and TV", or null when the client isn't used. */
export function usedForLabel(movies: boolean, tv: boolean): string | null {
  if (movies && tv) return 'movies and TV';
  if (movies) return 'movies';
  if (tv) return 'TV';
  return null;
}
