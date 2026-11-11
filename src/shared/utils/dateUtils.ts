/**
 * Shared date and year extraction utilities
 */

export interface YearExtractable {
  year?: number;
  release_date?: string | Date | null;
}

/**
 * Robust year extraction that handles invalid dates and timezone issues
 * @param dateString Date string to extract year from
 * @returns Extracted year as string or undefined
 */
export const extractYear = (dateString?: string): string | undefined => {
  if (!dateString) return undefined;
  try {
    // Handle date parsing safely - extract year directly from string to avoid timezone issues
    const yearMatch = dateString.match(/^(\d{4})-/);
    if (yearMatch) {
      return yearMatch[1];
    }
    
    // Fallback to Date parsing if regex doesn't match
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return undefined;
    return date.getFullYear().toString();
  } catch {
    return undefined;
  }
};

/**
 * Formats year string with fallback
 * @param dateString Date string to extract year from
 * @returns Formatted year or 'TBA'
 */
export const formatYear = (dateString?: string): string => {
  const year = extractYear(dateString);
  return year || 'TBA';
};

/**
 * Formats a YYYY-MM-DD date as m/d/yy. Falls back to year-only, then 'TBA'.
 */
export const formatReleaseDateShort = (dateString?: string): string => {
  if (!dateString) return 'TBA';
  const [y, m, d] = dateString.split('-').map(Number);
  if (!y || !m || !d) return extractYear(dateString) || 'TBA';
  return `${m}/${d}/${String(y).slice(-2)}`;
};

/**
 * Extracts year from a request object that may have either a direct year field
 * or a release_date field in various formats (string, Date, or other)
 * 
 * @param request Object containing year and/or release_date fields
 * @returns Extracted year as number, or undefined if no valid year found
 */
export function extractYearFromRequest(request: YearExtractable): number | undefined {
  // Use the year field directly if available
  if (request.year) {
    return request.year;
  }
  
  // Fallback to extracting from release_date
  if (!request.release_date || request.release_date === null) {
    return undefined;
  }
  
  // Handle different possible types for release_date
  if (typeof request.release_date === 'string') {
    const year = parseInt(request.release_date.split('-')[0]);
    return isNaN(year) ? undefined : year;
  } 
  
  if (request.release_date instanceof Date) {
    return request.release_date.getFullYear();
  } 
  
  // Convert to string first, then extract year
  const dateStr = String(request.release_date);
  if (dateStr.includes('-')) {
    const year = parseInt(dateStr.split('-')[0]);
    return isNaN(year) ? undefined : year;
  }
  
  return undefined;
}

/**
 * Validates that a year is reasonable for movie releases
 * @param year Year to validate
 * @returns True if year is between 1900 and current year + 5
 */
export function isValidMovieYear(year?: number): boolean {
  if (!year) return false;
  const currentYear = new Date().getFullYear();
  return year >= 1900 && year <= currentYear + 5;
}

/**
 * Formats an air date for display
 */
export const formatAirDate = (dateString?: string): string => {
  if (!dateString) return 'TBA';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return 'TBA';
    return date.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'long',
      day: 'numeric'
    });
  } catch {
    return 'TBA';
  }
};

/**
 * Formats an air date for short display (used in episode lists)
 */
export const formatAirDateShort = (dateString?: string): string => {
  if (!dateString) return 'TBA';
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return 'TBA';
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  } catch {
    return 'TBA';
  }
};

/**
 * Checks if an episode is upcoming (not yet aired)
 */
export const isEpisodeUpcoming = (airDate: string | null): boolean => {
  if (!airDate) return false;
  const today = new Date();
  const episodeDate = new Date(airDate);
  return episodeDate > today;
};

/**
 * Gets countdown text for upcoming episodes
 * Returns human-readable countdown text like "Airs today", "Airs tomorrow", or "Airs in X days"
 * Returns empty string for past dates
 *
 * @param airDate Episode air date string (ISO format)
 * @returns Human-readable countdown text or empty string
 */
export const getEpisodeCountdownText = (airDate: string | null): string => {
  if (!airDate) return '';

  const today = new Date();
  today.setHours(0, 0, 0, 0); // Normalize to start of day
  const episodeDate = new Date(airDate);
  episodeDate.setHours(0, 0, 0, 0); // Normalize to start of day

  const diffTime = episodeDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'Airs today';
  if (diffDays === 1) return 'Airs tomorrow';
  if (diffDays < 0) return ''; // Past dates
  return `Airs in ${diffDays} days`;
};