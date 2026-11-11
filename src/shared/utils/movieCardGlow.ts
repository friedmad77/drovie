import { Movie, MovieRequest } from '../types';

export interface MovieGlowContext {
  movie: Movie;
  isRequested?: boolean;
  requestStatus?: string;
  isInSpecialSection?: 'featured' | 'in-theaters' | 'streaming-movies' | 'related' | 'recently-added';
}

/**
 * Standardized movie card glow logic for consistent visual feedback
 * 
 * Priority order (highest to lowest):
 * 1. Available on Plex - Green glow (movie is ready to watch)
 * 2. Special sections (Featured, In Theaters, Related) - Orange glow (Plex brand color)
 * 3. Request status-based colors - Status-specific colors
 * 4. Default requestable - Orange glow (Plex brand color for discoverability)
 */
export function getMovieCardGlowClass(context: MovieGlowContext): string {
  const { movie, isRequested, requestStatus, isInSpecialSection } = context;
  
  // Priority 1: Available on Plex (highest priority)
  if (movie.isAvailableOnPlex) {
    return 'hover:shadow-green-400/30';
  }
  
  // Priority 2: Special sections get Plex orange (before request status)
  if (isInSpecialSection) {
    switch (isInSpecialSection) {
      case 'recently-added':
        // Recently added should be green since they're available on Plex
        return 'hover:shadow-green-400/30';
      case 'featured':
      case 'in-theaters':
      case 'streaming-movies':
      case 'related':
        return 'hover:shadow-plex-orange/20';
    }
  }
  
  // Priority 3: Request status-based colors
  if (isRequested || requestStatus) {
    switch (requestStatus) {
      case 'wanted':
        return 'hover:shadow-yellow-400/20'; // Pending approval
      case 'acquiring':
        return 'hover:shadow-blue-500/20'; // Downloading/processing
      case 'available':
        return 'hover:shadow-green-400/30'; // Ready to watch
      case 'rejected':
        return 'hover:shadow-red-400/20'; // Request denied
      default:
        // Generic "requested" state
        return 'hover:shadow-blue-400/20';
    }
  }
  
  // Priority 4: Default state - Plex orange for discoverability
  return 'hover:shadow-plex-orange/20';
}

/**
 * Helper function for MovieRequest objects
 */
export function getRequestCardGlowClass(request: MovieRequest): string {
  return getMovieCardGlowClass({
    movie: request.movie,
    isRequested: true,
    requestStatus: request.status
  });
}

/**
 * Helper function for simple movie objects with request checking
 */
export function getSimpleMovieCardGlowClass(
  movie: Movie, 
  isRequested: boolean = false,
  specialSection?: 'featured' | 'in-theaters' | 'streaming-movies' | 'related' | 'recently-added'
): string {
  return getMovieCardGlowClass({
    movie,
    isRequested,
    isInSpecialSection: specialSection
  });
}