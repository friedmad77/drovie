/**
 * Utility functions for formatting movie and TV show ratings
 */

/**
 * Convert TMDB vote_average (0-10) to percentage (0-100)
 */
export const tmdbRatingToPercentage = (rating: number | null | undefined): number => {
  if (rating == null || isNaN(rating) || rating === 0) {
    return 0;
  }
  return Math.round(rating * 10);
};

/**
 * Format TMDB rating as a percentage string
 */
export const formatTmdbRatingAsPercentage = (rating: number | null | undefined): string => {
  const percentage = tmdbRatingToPercentage(rating);
  return percentage > 0 ? `${percentage}%` : 'N/A';
};

/**
 * Check if a TMDB rating is valid and should be displayed
 */
export const isValidTmdbRating = (rating: number | null | undefined): boolean => {
  return rating != null && !isNaN(rating) && rating > 0;
};