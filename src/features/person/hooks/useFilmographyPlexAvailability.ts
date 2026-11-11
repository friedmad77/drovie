/**
 * useFilmographyPlexAvailability
 *
 * Hook to check Plex availability for filmography credits.
 * Batch checks visible credits to show "On Plex" badges.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { PersonCredit } from '../../../shared/types';
import { api } from '../../../shared/utils/api';

interface PlexAvailabilityResult {
  isAvailable: boolean;
  mediaType: 'movie' | 'tv';
}

interface UseFilmographyPlexAvailabilityOptions {
  /** Enabled flag - set to false to disable checking */
  enabled?: boolean;
  /** Debounce delay in ms before checking (default: 500) */
  debounceMs?: number;
}

interface UseFilmographyPlexAvailabilityReturn {
  /** Map of credit key to availability status */
  availabilityMap: Map<string, boolean>;
  /** Whether currently loading */
  isLoading: boolean;
}

/**
 * Generate a unique key for a credit
 */
const getCreditKey = (credit: PersonCredit): string => {
  return `${credit.media_type}-${credit.id}`;
};

/**
 * Extract year from a credit
 */
const getCreditYear = (credit: PersonCredit): number | undefined => {
  const dateStr = credit.media_type === 'tv' ? credit.first_air_date : credit.release_date;
  if (!dateStr) return undefined;
  const year = parseInt(dateStr.split('-')[0], 10);
  return isNaN(year) ? undefined : year;
};

/**
 * Get the title from a credit
 */
const getCreditTitle = (credit: PersonCredit): string => {
  return credit.media_type === 'tv'
    ? (credit.name || credit.title || '')
    : (credit.title || credit.name || '');
};

export const useFilmographyPlexAvailability = (
  credits: PersonCredit[],
  options: UseFilmographyPlexAvailabilityOptions = {}
): UseFilmographyPlexAvailabilityReturn => {
  const { enabled = true, debounceMs = 500 } = options;

  const [availabilityMap, setAvailabilityMap] = useState<Map<string, boolean>>(new Map());
  const [isLoading, setIsLoading] = useState(false);

  // Track which credits we've already checked to avoid duplicate requests
  const checkedCreditsRef = useRef<Set<string>>(new Set());
  // Debounce timer
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkCredits = useCallback(async (creditsToCheck: PersonCredit[]) => {
    if (creditsToCheck.length === 0) return;

    // Filter out already-checked credits
    const uncheckedCredits = creditsToCheck.filter(
      credit => !checkedCreditsRef.current.has(getCreditKey(credit))
    );

    if (uncheckedCredits.length === 0) return;

    // Mark as being checked
    for (const credit of uncheckedCredits) {
      checkedCreditsRef.current.add(getCreditKey(credit));
    }

    setIsLoading(true);

    try {
      // Prepare items for batch check
      const items = uncheckedCredits.map(credit => ({
        id: credit.id,
        title: getCreditTitle(credit),
        mediaType: credit.media_type,
        year: getCreditYear(credit),
      }));

      const response = await api.checkPlexAvailabilityBatch(items);

      // Update availability map with results
      setAvailabilityMap(prev => {
        const newMap = new Map(prev);
        for (const [key, result] of Object.entries(response.results)) {
          newMap.set(key, (result as PlexAvailabilityResult).isAvailable);
        }
        return newMap;
      });
    } catch (error) {
      console.error('Failed to check Plex availability:', error);
      // On error, mark credits as unavailable to avoid retry loops
      setAvailabilityMap(prev => {
        const newMap = new Map(prev);
        for (const credit of uncheckedCredits) {
          newMap.set(getCreditKey(credit), false);
        }
        return newMap;
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Debounced check when credits change
  useEffect(() => {
    if (!enabled || credits.length === 0) return;

    // Clear previous timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Set new debounced timer
    debounceTimerRef.current = setTimeout(() => {
      checkCredits(credits);
    }, debounceMs);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [credits, enabled, debounceMs, checkCredits]);

  return {
    availabilityMap,
    isLoading,
  };
};

export default useFilmographyPlexAvailability;
