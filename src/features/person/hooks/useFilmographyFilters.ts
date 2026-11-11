/**
 * useFilmographyFilters Hook
 *
 * Manages filtering and sorting state for the filmography timeline.
 */

import { useState, useMemo, useCallback } from 'react';
import { PersonCredits, PersonCredit } from '../../../shared/types';

export type MediaTypeFilter = 'all' | 'movie' | 'tv';
export type DepartmentFilter = string; // 'all' | 'Acting' | 'Directing' | 'Writing' | etc.

export interface FilmographyFiltersState {
  mediaType: MediaTypeFilter;
  department: DepartmentFilter;
}

export interface UseFilmographyFiltersOptions {
  credits?: PersonCredits;
  initialMediaType?: MediaTypeFilter;
  initialDepartment?: DepartmentFilter;
  /** Person's birth year - credits before this year will be filtered out */
  birthYear?: number | null;
}

export interface UseFilmographyFiltersResult {
  filters: FilmographyFiltersState;
  setMediaType: (type: MediaTypeFilter) => void;
  setDepartment: (dept: DepartmentFilter) => void;
  availableDepartments: string[];
  filteredCredits: PersonCredit[];
  totalCount: number;
  filteredCount: number;
}

// Helper to extract display title from a credit
const getCreditTitle = (credit: PersonCredit): string => {
  return credit.media_type === 'tv' ? (credit.name || credit.title || '') : (credit.title || credit.name || '');
};

// Helper to get release date
const getCreditDate = (credit: PersonCredit): string | undefined => {
  return credit.media_type === 'tv' ? credit.first_air_date : credit.release_date;
};

// Helper to get year from date string
const getYear = (dateStr: string | undefined): number | null => {
  if (!dateStr) return null;
  const year = parseInt(dateStr.split('-')[0], 10);
  return isNaN(year) ? null : year;
};

export const useFilmographyFilters = ({
  credits,
  initialMediaType = 'all',
  initialDepartment = 'all',
  birthYear = null,
}: UseFilmographyFiltersOptions): UseFilmographyFiltersResult => {
  const [mediaType, setMediaType] = useState<MediaTypeFilter>(initialMediaType);
  const [department, setDepartment] = useState<DepartmentFilter>(initialDepartment);

  // Combine and deduplicate credits
  const allCredits = useMemo(() => {
    if (!credits) return [];

    const combined: PersonCredit[] = [];
    const seen = new Set<string>();

    // Process cast credits (Acting department)
    for (const credit of credits.cast || []) {
      const key = `${credit.media_type}-${credit.id}-${credit.character || 'cast'}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push({
          ...credit,
          department: 'Acting',
        });
      }
    }

    // Process crew credits
    for (const credit of credits.crew || []) {
      const key = `${credit.media_type}-${credit.id}-${credit.job || credit.department}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(credit);
      }
    }

    // Filter out credits with dates before the person's birth year
    // This handles TV shows where TMDB returns the show's premiere date instead of
    // when the person actually appeared (e.g., SNL started 1975 but actor appeared in 2024)
    if (birthYear) {
      return combined.filter(credit => {
        const dateStr = getCreditDate(credit);
        const year = getYear(dateStr);
        // Keep credits with no date or dates on/after birth year
        return year === null || year >= birthYear;
      });
    }

    return combined;
  }, [credits, birthYear]);

  // Get available departments from credits
  const availableDepartments = useMemo(() => {
    const depts = new Set<string>();
    for (const credit of allCredits) {
      if (credit.department) {
        depts.add(credit.department);
      }
    }
    return Array.from(depts).sort();
  }, [allCredits]);

  // Filter and sort credits
  const filteredCredits = useMemo(() => {
    let result = [...allCredits];

    // Filter by media type
    if (mediaType !== 'all') {
      result = result.filter(credit => credit.media_type === mediaType);
    }

    // Filter by department
    if (department !== 'all') {
      result = result.filter(credit => credit.department === department);
    }

    // Sort by date (most recent first), unknown dates at the TOP
    result.sort((a, b) => {
      const dateA = getCreditDate(a);
      const dateB = getCreditDate(b);
      const yearA = getYear(dateA);
      const yearB = getYear(dateB);

      // Unknown dates go to the TOP (before all dated entries)
      if (yearA === null && yearB === null) {
        // Both unknown - sort alphabetically
        return getCreditTitle(a).localeCompare(getCreditTitle(b));
      }
      if (yearA === null) return -1; // a (no date) comes before b (has date)
      if (yearB === null) return 1;  // b (no date) comes before a (has date)

      // Sort by year descending (most recent first)
      if (yearB !== yearA) {
        return yearB - yearA;
      }

      // Same year - sort by full date if available
      if (dateA && dateB) {
        return dateB.localeCompare(dateA);
      }

      // Fall back to alphabetical
      return getCreditTitle(a).localeCompare(getCreditTitle(b));
    });

    return result;
  }, [allCredits, mediaType, department]);

  const handleSetMediaType = useCallback((type: MediaTypeFilter) => {
    setMediaType(type);
  }, []);

  const handleSetDepartment = useCallback((dept: DepartmentFilter) => {
    setDepartment(dept);
  }, []);

  return {
    filters: { mediaType, department },
    setMediaType: handleSetMediaType,
    setDepartment: handleSetDepartment,
    availableDepartments,
    filteredCredits,
    totalCount: allCredits.length,
    filteredCount: filteredCredits.length,
  };
};
