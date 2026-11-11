/**
 * PersonKnownFor
 *
 * Horizontal carousel showing the person's most popular works in their primary role.
 * Uses ContentListSection for consistent styling with other carousels.
 * Includes Movies/TV toggle filter like ActorMovies component.
 *
 * Department-aware: For actors, shows cast credits. For directors/writers/etc.,
 * shows crew credits filtered by their department.
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Star } from 'lucide-react';
import { LocalActivity, TvGen } from '../../../shared/components/ui/icons';
import { ContentListSection } from '../../../shared/components/ui/ContentListSection';
import { Movie, TVShow, PersonCredit, PersonDetails } from '../../../shared/types';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';

interface PersonKnownForProps {
  person: PersonDetails;
  className?: string;
}

type ContentItem = Movie | TVShow;
type ContentFilter = 'movies' | 'tv';

/**
 * Convert PersonCredit to Movie or TVShow format
 * that ContentListSection expects
 */
const creditToContentItem = (credit: PersonCredit): ContentItem => {
  if (credit.media_type === 'movie') {
    return {
      id: credit.id,
      title: credit.title || credit.name || 'Unknown',
      overview: '',
      poster_path: credit.poster_path,
      backdrop_path: credit.backdrop_path,
      release_date: credit.release_date || '',
      vote_average: credit.vote_average || 0,
      genre_ids: [],
      popularity: credit.popularity,
    } as Movie;
  } else {
    return {
      id: credit.id,
      name: credit.name || credit.title || 'Unknown',
      title: credit.name || credit.title, // Alias for compatibility
      overview: '',
      poster_path: credit.poster_path,
      backdrop_path: credit.backdrop_path,
      first_air_date: credit.first_air_date || '',
      vote_average: credit.vote_average || 0,
      genre_ids: [],
      popularity: credit.popularity,
    } as TVShow;
  }
};

/**
 * Score a credit for "known for" ranking
 * Prioritizes: lead roles, well-known content (high vote count), popularity
 */
const scoreCredit = (credit: PersonCredit): number => {
  let billingScore: number;

  if (credit.media_type === 'tv') {
    // For TV: use episode count as proxy for prominence
    const episodes = credit.episode_count ?? 1;
    billingScore = Math.min(100, episodes * 2);
  } else {
    // For movies: billing order (0 = lead, 10+ = minor)
    const order = credit.order ?? 100;
    billingScore = Math.max(0, 100 - (order * 10));
  }

  // Vote count indicates cultural recognition
  const votes = credit.vote_count ?? 0;
  const voteScore = Math.min(100, Math.log10(Math.max(1, votes)) * 25);

  // Popularity is a secondary factor
  const popScore = Math.min(50, (credit.popularity ?? 0) * 2);

  // Combined score: prominence (50%) + recognition (35%) + popularity (15%)
  return (billingScore * 0.5) + (voteScore * 0.35) + (popScore * 0.15);
};

/**
 * Generate "known for" credits from combined credits based on department
 */
const generateKnownForCredits = (
  person: PersonDetails,
  maxCredits: number = 15
): PersonCredit[] => {
  const department = person.known_for_department?.toLowerCase();
  const credits = person.combined_credits;

  // For actors, use cast credits (or fall back to pre-computed known_for)
  if (department === 'acting' || !department) {
    // Use pre-computed known_for if available (already sorted by backend)
    if (person.known_for && person.known_for.length > 0) {
      return person.known_for;
    }
    // Fall back to scoring cast credits
    if (!credits?.cast) return [];

    const seen = new Set<string>();
    const unique: PersonCredit[] = [];

    for (const credit of credits.cast) {
      const key = `${credit.media_type}_${credit.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(credit);
      }
    }

    return unique
      .map(credit => ({ credit, score: scoreCredit(credit) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, maxCredits)
      .map(item => item.credit);
  }

  // For crew (directors, writers, producers, etc.), filter by matching department
  if (!credits?.crew) return [];

  const seen = new Set<string>();
  const unique: PersonCredit[] = [];

  for (const credit of credits.crew) {
    // Match department (case-insensitive)
    if (credit.department?.toLowerCase() !== department) continue;

    const key = `${credit.media_type}_${credit.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(credit);
    }
  }

  return unique
    .map(credit => ({ credit, score: scoreCredit(credit) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCredits)
    .map(item => item.credit);
};

export const PersonKnownFor: React.FC<PersonKnownForProps> = ({
  person,
  className = '',
}) => {
  const [filter, setFilter] = useState<ContentFilter>('movies');
  const [hoveredButton, setHoveredButton] = useState<ContentFilter | null>(null);
  const [canHover, setCanHover] = useState<boolean>(() => {
    return typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });
  const { navigateToMovie, navigateToTVShow } = useDetailsNavigation();

  // Generate department-aware known for credits
  const knownForCredits = useMemo(() =>
    generateKnownForCredits(person),
  [person]);

  // Determine section title based on department
  const sectionTitle = useMemo(() => {
    const dept = person.known_for_department;
    if (!dept) {
      return 'Known For';
    }
    return `Known for ${dept}`;
  }, [person.known_for_department]);

  // Only enable hover-driven UI affordances on devices that support hover
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia('(hover: hover) and (pointer: fine)');
    const handleChange = (event: MediaQueryListEvent) => setCanHover(event.matches);

    setCanHover(mql.matches);

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => mql.removeEventListener('change', handleChange);
    }

    // Safari < 14 fallback
    mql.addListener(handleChange);
    return () => mql.removeListener(handleChange);
  }, []);

  // Convert all credits to content items
  const allContent = useMemo(() => {
    if (!knownForCredits || knownForCredits.length === 0) return [];
    return knownForCredits.map(creditToContentItem);
  }, [knownForCredits]);

  // Check if we have content of each type
  const hasMovies = useMemo(() =>
    knownForCredits?.some(c => c.media_type === 'movie') ?? false,
  [knownForCredits]);

  const hasTVShows = useMemo(() =>
    knownForCredits?.some(c => c.media_type === 'tv') ?? false,
  [knownForCredits]);

  // Set initial filter based on available content
  useEffect(() => {
    if (hasMovies) {
      setFilter('movies');
    } else if (hasTVShows) {
      setFilter('tv');
    }
  }, [hasMovies, hasTVShows]);

  // Filter content based on selected type
  const content = useMemo(() => {
    if (filter === 'movies') {
      return allContent.filter((item): item is Movie =>
        'title' in item && 'release_date' in item
      );
    } else {
      return allContent.filter((item): item is TVShow =>
        'name' in item && 'first_air_date' in item
      );
    }
  }, [allContent, filter]);

  const handleContentClick = (item: ContentItem) => {
    if ('title' in item && 'release_date' in item) {
      navigateToMovie({ movie: item as Movie, context: 'list' });
    } else if ('name' in item && 'first_air_date' in item) {
      navigateToTVShow({ tvShow: item as TVShow, context: 'list' });
    }
  };

  if (!knownForCredits || knownForCredits.length === 0) {
    return null;
  }

  // Only show toggle if both content types exist
  const showToggle = hasMovies && hasTVShows;

  // Create toggle control (matches ActorMovies exactly)
  const toggleControl = showToggle ? (
    <div className="ml-4 flex items-center gap-1 bg-plex-gray/30 rounded-lg p-0.5">
      <button
        onClick={() => setFilter('movies')}
        onMouseEnter={canHover ? () => setHoveredButton('movies') : undefined}
        onMouseLeave={canHover ? () => setHoveredButton(null) : undefined}
        className={`px-2 py-1 rounded transition-all duration-200 flex items-center gap-1.5 overflow-hidden ${
          filter === 'movies'
            ? 'bg-plex-orange text-white'
            : 'text-gray-400 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
        }`}
      >
        <LocalActivity className="h-5 w-5 flex-shrink-0" />
        <span
          className={`text-sm font-medium whitespace-nowrap transition-all duration-200 ${
            filter === 'movies' || hoveredButton === 'movies'
              ? 'max-w-[100px] opacity-100'
              : 'max-w-0 opacity-0'
          }`}
        >
          Movies
        </span>
      </button>
      <button
        onClick={() => setFilter('tv')}
        onMouseEnter={canHover ? () => setHoveredButton('tv') : undefined}
        onMouseLeave={canHover ? () => setHoveredButton(null) : undefined}
        className={`px-2 py-1 rounded transition-all duration-200 flex items-center gap-1.5 overflow-hidden ${
          filter === 'tv'
            ? 'bg-plex-orange text-white'
            : 'text-gray-400 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
        }`}
      >
        <TvGen className="h-5 w-5 flex-shrink-0" />
        <span
          className={`text-sm font-medium whitespace-nowrap transition-all duration-200 ${
            filter === 'tv' || hoveredButton === 'tv'
              ? 'max-w-[100px] opacity-100'
              : 'max-w-0 opacity-0'
          }`}
        >
          TV Shows
        </span>
      </button>
    </div>
  ) : null;

  return (
    <div className={className}>
      <ContentListSection
        title={sectionTitle}
        icon={Star}
        content={content}
        loading={false}
        error={null}
        navigationContext="actor"
        onContentClick={handleContentClick}
        customHeaderContent={toggleControl}
        forceHorizontalScroll={true}
        emptyStateMessage={{
          primary: filter === 'movies'
            ? 'No movies in known works.'
            : 'No TV shows in known works.',
          secondary: 'Try switching the filter above.'
        }}
      />
    </div>
  );
};

PersonKnownFor.displayName = 'PersonKnownFor';
