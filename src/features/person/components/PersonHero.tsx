/**
 * PersonHero
 *
 * Hero section displaying person's profile photo, name, key info, and biography.
 * Includes department badge, birth/death info, and expandable bio.
 *
 * In drawer mode (mobile/tablet), displays a square background image from their
 * most popular work with parallax scroll effect and name overlaid at the bottom,
 * mimicking the movie details page pattern.
 */

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { PersonDetails } from '../../../shared/types';
import { User, ChevronDown, ChevronUp } from 'lucide-react';
import { ZoomablePoster } from '../../../shared/components/ui/ZoomablePoster';
import { PersonActions } from '../../personalization/components/PersonActions';

interface PersonHeroProps {
  person: PersonDetails;
  backdropUrl?: string | null;
  /** When true, uses drawer-specific styling (square hero with parallax) */
  isInDrawer?: boolean;
  /** Scroll container ref for drawer mode parallax effect */
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
}

/**
 * Truncate text to approximately N sentences
 */
const truncateToSentences = (text: string, maxSentences: number = 3): { truncated: string; isTruncated: boolean } => {
  if (!text) return { truncated: '', isTruncated: false };

  // Split by sentence endings (., !, ?) followed by space or end of string
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];

  if (sentences.length <= maxSentences) {
    return { truncated: text, isTruncated: false };
  }

  const truncated = sentences.slice(0, maxSentences).join(' ').trim();
  return { truncated, isTruncated: true };
};

/**
 * Format birth/death year display
 * Returns "Born YYYY" or "(YYYY-YYYY)" for deceased
 * Handles both date strings (YYYY-MM-DD) and timestamps (milliseconds)
 */
const formatLifespan = (birthday?: string | number | null, deathday?: string | number | null): string | null => {
  if (!birthday) return null;

  // Convert timestamp to date string if needed
  let birthDateStr: string;
  if (typeof birthday === 'number') {
    birthDateStr = new Date(birthday).toISOString().split('T')[0];
  } else {
    birthDateStr = birthday;
  }

  const birthYear = birthDateStr.split('-')[0];

  if (deathday) {
    let deathDateStr: string;
    if (typeof deathday === 'number') {
      deathDateStr = new Date(deathday).toISOString().split('T')[0];
    } else {
      deathDateStr = deathday;
    }
    const deathYear = deathDateStr.split('-')[0];
    return `(${birthYear}–${deathYear})`;
  }

  return `Born ${birthYear}`;
};

export const PersonHero: React.FC<PersonHeroProps> = ({
  person,
  backdropUrl,
  isInDrawer = false,
  scrollContainerRef,
}) => {
  const [isBioExpanded, setIsBioExpanded] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const [backgroundLoaded, setBackgroundLoaded] = useState(false);
  const backgroundImgRef = useRef<HTMLImageElement>(null);
  const backgroundContainerRef = useRef<HTMLDivElement>(null);

  // Silence unused variable - backdropUrl reserved for potential future desktop hero background
  void backdropUrl;

  // Build profile image URL for drawer mode (cropped to square)
  const profileImageUrl = useMemo(() => {
    if (!person.profile_path) return null;
    if (person.profile_path.startsWith('http')) return person.profile_path;
    return `https://image.tmdb.org/t/p/w780${person.profile_path}`;
  }, [person.profile_path]);

  // Parallax scroll effect for drawer mode - mimics MovieInfo.tsx pattern
  useEffect(() => {
    if (!isInDrawer || !profileImageUrl || !backgroundContainerRef.current) {
      return;
    }

    const scrollContainer = scrollContainerRef?.current;

    const handleScroll = () => {
      const currentScrollY = scrollContainer
        ? scrollContainer.scrollTop
        : window.scrollY;
      // Parallax speed: 0.5x (image moves at half the scroll speed)
      const parallaxOffset = currentScrollY * 0.5;
      setScrollY(parallaxOffset);
    };

    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    } else {
      window.addEventListener('scroll', handleScroll, { passive: true });
    }
    handleScroll(); // Initial calculation

    return () => {
      if (scrollContainer) {
        scrollContainer.removeEventListener('scroll', handleScroll);
      } else {
        window.removeEventListener('scroll', handleScroll);
      }
    };
  }, [isInDrawer, profileImageUrl, scrollContainerRef]);

  // Reset loaded state when profile image changes
  useEffect(() => {
    setBackgroundLoaded(false);

    // Check if image is already cached
    requestAnimationFrame(() => {
      if (backgroundImgRef.current?.complete && backgroundImgRef.current?.naturalHeight > 0) {
        setBackgroundLoaded(true);
      }
    });
  }, [profileImageUrl]);

  const lifespan = formatLifespan(person.birthday, person.deathday);

  const { truncated: truncatedBio, isTruncated: bioIsTruncated } = useMemo(() => {
    return truncateToSentences(person.biography || '', 3);
  }, [person.biography]);

  const displayBio = isBioExpanded ? person.biography : truncatedBio;

  // In drawer mode, show square profile image with parallax and name overlay
  if (isInDrawer) {
    return (
      <div className="relative">
        {/* Square profile image with parallax - cropped from portrait to square */}
        <div
          ref={backgroundContainerRef}
          className="relative overflow-hidden -mx-4 sm:-mx-6 mb-4 aspect-square"
        >
          {profileImageUrl ? (
            <img
              ref={backgroundImgRef}
              src={profileImageUrl}
              alt={person.name}
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ease-in-out ${
                backgroundLoaded ? 'opacity-100' : 'opacity-0'
              }`}
              style={{
                objectPosition: 'center 25%',
                transform: `translateY(${scrollY}px) scale(1.1)`,
                willChange: 'transform, opacity',
              }}
              onLoad={() => {
                setTimeout(() => setBackgroundLoaded(true), 50);
              }}
            />
          ) : (
            /* Fallback: gradient background with silhouette icon */
            <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center">
              <User className="w-32 h-32 text-gray-600" />
            </div>
          )}

          {/* Gradient overlay for text readability */}
          <div
            className="absolute inset-0 pointer-events-none z-5"
            style={{
              background:
                'linear-gradient(to bottom, transparent 0%, transparent 40%, rgba(17, 24, 39, 0.5) 60%, rgba(17, 24, 39, 0.8) 80%, rgb(17, 24, 39) 95%)',
            }}
          />

          {/* Bottom overlay with name and lifespan */}
          <div className="absolute bottom-0 left-0 right-0 flex flex-col items-center pb-4 px-4 z-10">
            {/* Person name */}
            <h1
              className={`text-3xl sm:text-4xl font-bold text-white text-center leading-tight transition-opacity duration-300 ease-in-out ${
                backgroundLoaded ? 'opacity-100' : 'opacity-0'
              }`}
              style={{
                textShadow: '0 2px 8px rgba(0, 0, 0, 0.8), 0 4px 16px rgba(0, 0, 0, 0.6)',
              }}
            >
              {person.name}
            </h1>

            {/* Metadata line - lifespan */}
            {lifespan && (
              <div className="flex items-center justify-center gap-2 text-sm text-gray-300 mt-2">
                <span>{lifespan}</span>
              </div>
            )}

            <PersonActions personId={person.id} size="compact" className="mt-3" />
          </div>
        </div>

        {/* Biography section for drawer mode */}
        {person.biography && (
          <div className="px-4 sm:px-6 pb-4">
            <p className="text-gray-300 leading-relaxed whitespace-pre-line text-sm">
              {displayBio}
            </p>

            {bioIsTruncated && (
              <button
                onClick={() => setIsBioExpanded(!isBioExpanded)}
                className="mt-2 flex items-center gap-1 text-orange-400 hover:text-orange-300 transition-colors text-sm font-medium"
              >
                {isBioExpanded ? (
                  <>
                    <span>Show less</span>
                    <ChevronUp className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <span>Read more</span>
                    <ChevronDown className="w-4 h-4" />
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // Default page mode (desktop) - standard layout with profile photo and info
  return (
    <div className="relative">
      {/* Content - backdrop is handled by PersonDetailsContainer on desktop */}
      <div className="relative z-10">
        <div className="flex flex-col md:flex-row gap-6 md:gap-8">
          {/* Profile photo - matches movie poster styling from MovieDetailsContainer */}
          <div className="flex-shrink-0 w-60 sm:w-72 mx-auto md:mx-0">
            <div className="aspect-[2/3] relative overflow-hidden rounded-lg shadow-xl border border-plex-gray-light bg-plex-dark">
              {person.profile_path ? (
                <ZoomablePoster
                  posterPath={person.profile_path}
                  alt={person.name}
                  className="w-full h-full object-cover cursor-pointer"
                  showFallback={false}
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center">
                  <User className="w-20 h-20 text-gray-600" />
                </div>
              )}
            </div>
          </div>

          {/* Info */}
          <div className="flex-1 text-center md:text-left pt-2">
            {/* Name */}
            <h1 className="text-3xl md:text-4xl lg:text-5xl font-bold text-white mb-3">
              {person.name}
            </h1>

            {/* Lifespan */}
            {lifespan && (
              <p className="text-gray-400 text-lg">
                {lifespan}
                {person.place_of_birth && (
                  <span className="text-gray-500"> · {person.place_of_birth}</span>
                )}
              </p>
            )}

            {/* Death indicator for deceased people */}
            {person.deathday && (
              <p className="text-gray-500 text-sm mt-1">
                Passed away on {new Date(person.deathday).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            )}

            <PersonActions personId={person.id} className="mt-4 justify-center md:justify-start" />

            {/* Biography */}
            {person.biography && (
              <div className="mt-4">
                <p className="text-gray-300 leading-relaxed whitespace-pre-line text-sm md:text-base">
                  {displayBio}
                </p>

                {bioIsTruncated && (
                  <button
                    onClick={() => setIsBioExpanded(!isBioExpanded)}
                    className="mt-2 flex items-center gap-1 text-orange-400 hover:text-orange-300 transition-colors text-sm font-medium md:mx-0 mx-auto"
                  >
                    {isBioExpanded ? (
                      <>
                        <span>Show less</span>
                        <ChevronUp className="w-4 h-4" />
                      </>
                    ) : (
                      <>
                        <span>Read more</span>
                        <ChevronDown className="w-4 h-4" />
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

PersonHero.displayName = 'PersonHero';
