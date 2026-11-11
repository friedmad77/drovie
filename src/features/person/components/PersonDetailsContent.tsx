/**
 * PersonDetailsContent
 *
 * Reusable person details component for both page and drawer contexts.
 * Displays hero section, biography, known for carousel, and filmography.
 */

import React, { useMemo, useCallback } from 'react';
import { Movie, TVShow, PersonDetails } from '../../../shared/types';
import { usePersonDetails } from '../hooks/usePersonDetails';
import { PersonDetailsSkeleton } from './PersonDetailsSkeleton';
import { PersonHero } from './PersonHero';
import { PersonFilmography } from './PersonFilmography';
import { PersonKnownFor } from './PersonKnownFor';

export interface PersonDetailsContentProps {
  /** Person ID to display */
  personId: number;
  /** Initial person data (optional, for faster initial render) */
  initialPerson?: Partial<PersonDetails>;
  /** Whether this content is rendered inside a drawer */
  isInDrawer?: boolean;
  /** Scroll container ref for drawer mode (uses window scroll otherwise) */
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  /** Callback when back navigation is requested */
  onBack?: () => void;
  /** Callback for navigation within drawer (movies, tv shows, persons) */
  onNavigate?: (
    type: 'movie' | 'tvshow' | 'season' | 'list' | 'person',
    id: number,
    data?: Movie | TVShow | PersonDetails,
    seasonNumber?: number
  ) => void;
  /** Callback to set subtitle in drawer header (e.g., "Filmography") */
  onSubtitleChange?: (subtitle: string | null) => void;
}

/**
 * PersonDetailsContent - Reusable person details component
 *
 * This component contains all the rendering logic for person details
 * and can be used both in the PersonDetailsPage and in the drawer.
 *
 * When `isInDrawer` is true:
 * - Uses scrollContainerRef for scroll tracking (instead of window)
 * - Uses onNavigate callback for internal navigation
 */
export const PersonDetailsContent: React.FC<PersonDetailsContentProps> = ({
  personId,
  initialPerson,
  isInDrawer = false,
  scrollContainerRef,
  onBack,
  onNavigate,
  onSubtitleChange,
}) => {
  const { person, loading, error } = usePersonDetails({
    personId,
    initialPerson,
  });

  // Get backdrop URL from the most popular work
  const backdropUrl = useMemo(() => {
    if (!person?.known_for || person.known_for.length === 0) {
      return null;
    }

    // Find the first credit with a backdrop
    for (const credit of person.known_for) {
      if (credit.backdrop_path) {
        // Construct full URL (should already have full path from API transform)
        if (credit.backdrop_path.startsWith('http')) {
          return credit.backdrop_path;
        }
        return `https://image.tmdb.org/t/p/w1280${credit.backdrop_path}`;
      }
    }
    return null;
  }, [person?.known_for]);

  // Extract birth year for filtering out impossible credits
  // (e.g., TV shows using premiere date instead of appearance date)
  const birthYear = useMemo(() => {
    if (!person?.birthday) return null;
    
    // Handle both string dates (YYYY-MM-DD) and timestamps (number)
    let dateStr: string;
    if (typeof person.birthday === 'number') {
      dateStr = new Date(person.birthday).toISOString().split('T')[0];
    } else {
      dateStr = person.birthday;
    }
    
    const year = parseInt(dateStr.split('-')[0], 10);
    return isNaN(year) ? null : year;
  }, [person?.birthday]);

  // Handler for filmography visibility changes - sets subtitle in drawer header
  const handleFilmographyVisibilityChange = useCallback((isBehind: boolean) => {
    if (isInDrawer && onSubtitleChange) {
      onSubtitleChange(isBehind ? 'Filmography' : null);
    }
  }, [isInDrawer, onSubtitleChange]);

  // Loading state
  if (loading && !person) {
    return <PersonDetailsSkeleton isInDrawer={isInDrawer} />;
  }

  // Error state
  if (error && !person) {
    return (
      <div className="min-h-screen bg-[#1a1a1a] flex items-center justify-center">
        <div className="text-center px-4">
          <h2 className="text-2xl font-bold text-white mb-4">Error Loading Person</h2>
          <p className="text-gray-400 mb-6">{error}</p>
          {onBack && (
            <button
              onClick={onBack}
              className="px-6 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition-colors"
            >
              Go Back
            </button>
          )}
        </div>
      </div>
    );
  }

  // No person found
  if (!person) {
    return (
      <div className="min-h-screen bg-[#1a1a1a] flex items-center justify-center">
        <div className="text-center px-4">
          <h2 className="text-2xl font-bold text-white mb-4">Person Not Found</h2>
          <p className="text-gray-400 mb-6">
            We couldn&apos;t find the person you&apos;re looking for.
          </p>
          {onBack && (
            <button
              onClick={onBack}
              className="px-6 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition-colors"
            >
              Go Back
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#1a1a1a]">
      {/* Hero section */}
      <PersonHero
        person={person}
        backdropUrl={backdropUrl}
        isInDrawer={isInDrawer}
        scrollContainerRef={scrollContainerRef}
      />

      {/* Content */}
      <div className={`relative z-10 ${isInDrawer ? 'pl-8 pr-4' : 'px-4'} md:px-8 lg:px-12 max-w-7xl mx-auto pb-12`}>
        {/* Known For - Department-aware display of person's most notable works */}
        <PersonKnownFor
          person={person}
          className={isInDrawer ? '' : 'mt-10'}
        />

        {/* Filmography */}
        <PersonFilmography
          personId={person.id}
          credits={person.combined_credits}
          birthYear={birthYear}
          className={isInDrawer ? 'mt-6' : 'mt-10'}
          onNavigate={onNavigate}
          isInDrawer={isInDrawer}
          scrollContainerRef={scrollContainerRef}
          onVisibilityChange={handleFilmographyVisibilityChange}
        />
      </div>
    </div>
  );
};

PersonDetailsContent.displayName = 'PersonDetailsContent';
