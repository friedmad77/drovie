// Fallback placeholder SVG for failed image loads
export const FALLBACK_POSTER_SVG = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMzAwIiBoZWlnaHQ9IjQ1MCIgdmlld0JveD0iMCAwIDMwMCA0NTAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHdpZHRoPSIzMDAiIGhlaWdodD0iNDUwIiBmaWxsPSIjMzc0MTUxIi8+Cjx0ZXh0IHg9IjE1MCIgeT0iMjI1IiBmb250LWZhbWlseT0iQXJpYWwsIHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTgiIGZpbGw9IiM5Q0EzQUYiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGRvbWluYW50LWJhc2VsaW5lPSJjZW50cmFsIj5JbWFnZSBFcnJvcjwvdGV4dD4KPC9zdmc+Cg==';

// Available TMDB image sizes in order of preference (largest to smallest)
const TMDB_IMAGE_SIZES = ['w500', 'w342', 'w300', 'w185'];

/**
 * Get the full poster URL for TMDB poster paths with fallback sizes
 * @param posterPath - The poster path from TMDB (can be null, relative path, or full URL)
 * @param sizeIndex - Index of the image size to use (0 = w500, 1 = w342, etc.)
 * @returns Full URL to the poster image or fallback image
 */
export const getPosterUrl = (posterPath: string | null, sizeIndex: number = 0): string => {
  if (!posterPath) {
    // Use a data URI for a reliable fallback - no external dependencies
    return 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMzAwIiBoZWlnaHQ9IjQ1MCIgdmlld0JveD0iMCAwIDMwMCA0NTAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHdpZHRoPSIzMDAiIGhlaWdodD0iNDUwIiBmaWxsPSIjMzc0MTUxIi8+Cjx0ZXh0IHg9IjE1MCIgeT0iMjI1IiBmb250LWZhbWlseT0iQXJpYWwsIHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTgiIGZpbGw9IiM5Q0EzQUYiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGRvbWluYW50LWJhc2VsaW5lPSJjZW50cmFsIj5ObyBQb3N0ZXI8L3RleHQ+Cjwvc3ZnPgo=';
  }
  
  // Trim whitespace from the URL (fixes issue with leading/trailing spaces from Plex sync)
  const trimmedPath = posterPath.trim();
  
  // Handle empty string case
  if (trimmedPath === '') {
    return 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMzAwIiBoZWlnaHQ9IjQ1MCIgdmlld0JveD0iMCAwIDMwMCA0NTAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+CjxyZWN0IHdpZHRoPSIzMDAiIGhlaWdodD0iNDUwIiBmaWxsPSIjMzc0MTUxIi8+Cjx0ZXh0IHg9IjE1MCIgeT0iMjI1IiBmb250LWZhbWlseT0iQXJpYWwsIHNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTgiIGZpbGw9IiM5Q0EzQUYiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGRvbWluYW50LWJhc2VsaW5lPSJjZW50cmFsIj5ObyBQb3N0ZXI8L3RleHQ+Cjwvc3ZnPgo=';
  }
  
  // If it's already a full URL, modify the size if it's a TMDB URL
  if (trimmedPath.startsWith('http')) {
    if (trimmedPath.includes('image.tmdb.org/t/p/')) {
      // Extract the path part and rebuild with the desired size
      const pathMatch = trimmedPath.match(/\/t\/p\/w\d+(.+)$/);
      if (pathMatch) {
        // If sizeIndex exceeds available sizes, use the smallest one (w185)
        const size = sizeIndex < TMDB_IMAGE_SIZES.length
          ? TMDB_IMAGE_SIZES[sizeIndex]
          : TMDB_IMAGE_SIZES[TMDB_IMAGE_SIZES.length - 1];
        return `https://image.tmdb.org/t/p/${size}${pathMatch[1]}`;
      }
    }
    return trimmedPath;
  }

  // Backend-rooted paths (e.g. /api/plex/proxy-image?url=...) are returned by
  // the Plex-thumb override in /movies/plex/recently-added and /lists/:id/items
  // when an admin has selected a Plex coverPoster. They're meant to resolve
  // against the current origin, NOT to be prepended with the TMDB CDN base.
  if (trimmedPath.startsWith('/api/')) {
    return trimmedPath;
  }

  // Get the appropriate size, defaulting to smallest available if index is out of bounds
  const size = sizeIndex < TMDB_IMAGE_SIZES.length
    ? TMDB_IMAGE_SIZES[sizeIndex]
    : TMDB_IMAGE_SIZES[TMDB_IMAGE_SIZES.length - 1];

  // Normalize poster path - ensure it starts with /
  const normalizedPath = trimmedPath.startsWith('/') ? trimmedPath : `/${trimmedPath}`;

  // Prepend the TMDB base URL with the selected size
  return `https://image.tmdb.org/t/p/${size}${normalizedPath}`;
};

/**
 * Build a full TMDB backdrop URL at the given size (defaults to w1280).
 * Accepts a relative path, full URL, or null; returns null when there is
 * no usable input so callers can branch on absence.
 */
export const getBackdropUrl = (
  backdropPath: string | null | undefined,
  size: 'w300' | 'w780' | 'w1280' | 'original' = 'w1280'
): string | null => {
  if (!backdropPath) return null;
  const trimmed = backdropPath.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http')) return trimmed;
  if (trimmed.startsWith('/api/')) return trimmed;  // backend proxy URL — keep relative
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `https://image.tmdb.org/t/p/${size}${normalized}`;
};

/**
 * Build a full TMDB person profile URL at the given size (defaults to w185).
 * Mirrors getBackdropUrl's null-passthrough behavior.
 */
export const getProfileUrl = (
  profilePath: string | null | undefined,
  size: 'w45' | 'w185' | 'h632' | 'original' = 'w185'
): string | null => {
  if (!profilePath) return null;
  const trimmed = profilePath.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http')) return trimmed;
  if (trimmed.startsWith('/api/')) return trimmed;  // backend proxy URL — keep relative
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `https://image.tmdb.org/t/p/${size}${normalized}`;
};

/**
 * Handle image loading errors by replacing with fallback
 * @param e - The error event from img onError
 */
export const handlePosterError = (e: React.SyntheticEvent<HTMLImageElement>) => {
  const target = e.target as HTMLImageElement;
  const originalSrc = target.src;
  
  // Prevent infinite error loops
  if (target.src !== FALLBACK_POSTER_SVG && !target.dataset.retried) {
    console.warn('Poster image failed to load, retrying once:', originalSrc);
    // Try once more with cache busting
    target.dataset.retried = 'true';
    target.src = originalSrc + (originalSrc.includes('?') ? '&' : '?') + 't=' + Date.now();
  } else if (target.src !== FALLBACK_POSTER_SVG) {
    console.error('Poster image failed to load after retry:', originalSrc);
    target.src = FALLBACK_POSTER_SVG;
  }
};