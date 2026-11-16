/**
 * PersonDetailsPage
 *
 * Full-page view for person details (actors, directors, crew).
 * Displays hero section, biography, known for carousel, and filmography timeline.
 */

import React, { useMemo, useState, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { PersonDetails } from '../../../shared/types';
import { usePersonDetails } from '../hooks/usePersonDetails';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useDetailsDrawer } from '../../../shared/contexts/DetailsDrawerContext';
import { PersonDetailsSkeleton } from '../components/PersonDetailsSkeleton';
import { PersonDetailsContainer } from '../components/PersonDetailsContainer';
import { PersonHero } from '../components/PersonHero';
import { PersonFilmography, FilmographyState } from '../components/PersonFilmography';
import { PersonKnownFor } from '../components/PersonKnownFor';

interface LocationState {
  person?: Partial<PersonDetails>;
  from?: string;
  context?: string;
}

export const PersonDetailsPage: React.FC = () => {
  const { id, slug } = useParams<{ id: string; slug?: string }>();
  const navigate = useNavigate();

  // Silence unused variable warning - slug is for SEO-friendly URLs only
  void slug;
  const location = useLocation();
  const state = location.state as LocationState;

  const { isDesktop, isMobile, isTablet } = useViewportDetection();
  // Desktop: PersonDetailsContainer draws the hero itself.
  const heroEnabled = !isMobile && !isTablet;
  const { state: drawerState } = useDetailsDrawer();

  // On mobile/tablet, if the drawer is open, it's handling the display
  const isDrawerHandlingDisplay = !isDesktop && drawerState.isOpen;

  const personId = id ? parseInt(id, 10) : undefined;

  const { person, loading, error } = usePersonDetails({
    personId,
    initialPerson: state?.person,
  });

  // Get backdrop URL from the most popular work (prioritize movies over TV)
  const backdropUrl = useMemo(() => {
    if (!person?.known_for || person.known_for.length === 0) {
      return null;
    }

    const getBackdropUrl = (path: string) => {
      if (path.startsWith('http')) return path;
      return `https://image.tmdb.org/t/p/w1280${path}`;
    };

    // First, try to find a movie with a backdrop
    for (const credit of person.known_for) {
      if (credit.media_type === 'movie' && credit.backdrop_path) {
        return getBackdropUrl(credit.backdrop_path);
      }
    }

    // Fall back to any credit with a backdrop (including TV)
    for (const credit of person.known_for) {
      if (credit.backdrop_path) {
        return getBackdropUrl(credit.backdrop_path);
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

  const handleBack = () => {
    if (state?.from) {
      navigate(state.from);
    } else {
      navigate(-1);
    }
  };

  // State for filmography sticky header integration
  const [isFilmographyBehindHeader, setIsFilmographyBehindHeader] = useState(false);
  const [filmographyFilters, setFilmographyFilters] = useState<FilmographyState | null>(null);

  const handleFilmographyVisibilityChange = useCallback((isBehind: boolean) => {
    setIsFilmographyBehindHeader(isBehind);
  }, []);

  const handleFilmographyFiltersReady = useCallback((state: FilmographyState) => {
    setFilmographyFilters(state);
  }, []);

  // Don't render if drawer is handling display on mobile
  if (isDrawerHandlingDisplay) {
    return null;
  }

  // Loading state
  if (loading && !person) {
    return <PersonDetailsSkeleton />;
  }

  // Error state
  if (error && !person) {
    return (
      <div className="min-h-screen bg-[#1a1a1a] flex items-center justify-center">
        <div className="text-center px-4">
          <h2 className="text-2xl font-bold text-white mb-4">Error Loading Person</h2>
          <p className="text-gray-400 mb-6">{error}</p>
          <button
            onClick={handleBack}
            className="px-6 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition-colors"
          >
            Go Back
          </button>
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
          <button
            onClick={handleBack}
            className="px-6 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-lg transition-colors"
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <PersonDetailsContainer
      person={person}
      backdropUrl={backdropUrl}
      isFilmographyBehindHeader={isFilmographyBehindHeader}
      filmographyFilters={filmographyFilters}
      heroReady={!loading}
    >
      {/* Hero section (phones; desktop's hero is drawn by the container) */}
      {!heroEnabled && <PersonHero person={person} backdropUrl={backdropUrl} />}

      {/* Known For - Department-aware display of person's most notable works */}
      <PersonKnownFor
        person={person}
        className={heroEnabled ? 'mt-6' : 'mt-10'}
      />

      {/* Filmography */}
      <PersonFilmography
        personId={person.id}
        credits={person.combined_credits}
        birthYear={birthYear}
        className="mt-10"
        onVisibilityChange={handleFilmographyVisibilityChange}
        onFiltersReady={handleFilmographyFiltersReady}
      />
    </PersonDetailsContainer>
  );
};

PersonDetailsPage.displayName = 'PersonDetailsPage';
