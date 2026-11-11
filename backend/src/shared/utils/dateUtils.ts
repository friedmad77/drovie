/**
 * Backend date and year extraction utilities
 * Consolidated from frontend dateUtils to eliminate duplication
 */

export interface YearExtractable {
  year?: number;
  release_date?: string | Date | null;
}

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
 * Normalize a database date value to a `YYYY-MM-DD` string.
 *
 * node-postgres returns a `date` column as a JS `Date`, but the values are
 * declared and consumed as strings downstream — the email templates call
 * `.split('-')` on `firstAirDate`, which throws `TypeError: ... is not a
 * function` on a Date and (before that call site was wrapped) took the whole
 * notification with it. Any `SELECT` of a `date`/`timestamp` column feeding a
 * string-typed field should pass through here.
 *
 * Deliberately built from *local* calendar parts rather than
 * `toISOString().slice(0, 10)`: pg parses a bare `date` into local midnight, so
 * in a zone east of UTC the ISO form reports the previous calendar day — which
 * at a year boundary also reports the wrong year.
 *
 * @param value Date, date-ish string, or nullish
 * @returns `YYYY-MM-DD`, or undefined when there is no usable date
 */
export function toIsoDateString(value?: string | Date | null): string | undefined {
  if (!value) return undefined;

  if (value instanceof Date) {
    if (isNaN(value.getTime())) return undefined;
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // Already a string: keep just the date portion of an ISO timestamp.
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : undefined;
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