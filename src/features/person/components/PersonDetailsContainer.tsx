/**
 * PersonDetailsContainer
 *
 * Page layout for a person. Desktop gets the same full-width hero and content
 * card as the movie, show and season pages (PersonDetailHero); phones keep the
 * parallax backdrop and glass panel.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, X, Clapperboard, LayoutGrid, Film, Tv, ChevronDown } from 'lucide-react';
import { PersonDetails } from '../../../shared/types';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { FilmographyState } from './PersonFilmography';
import { getPosterUrl } from '../../../shared/utils/posterUtils';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { PersonDetailHero } from './PersonDetailHero';
import { HeroButton } from '../../../shared/components/detail-hero';
import { hasInAppHistory, restoreScrollState } from '../../../shared/utils/navigationHistory';

interface PersonDetailsContainerProps {
  person: PersonDetails;
  backdropUrl: string | null;
  children: React.ReactNode;
  /** Whether the filmography section has scrolled behind the page header */
  isFilmographyBehindHeader?: boolean;
  /** Current filmography filter state */
  filmographyFilters?: FilmographyState | null;
  /**
   * False while the full details are still loading. Coming from a cast card the
   * page starts with only a name and photo; revealing the hero then would play
   * the reveal twice, once now and again when the real backdrop arrives.
   */
  heroReady?: boolean;
}

export const PersonDetailsContainer: React.FC<PersonDetailsContainerProps> = ({
  person,
  backdropUrl,
  children,
  isFilmographyBehindHeader = false,
  filmographyFilters,
  heroReady = true,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as { from?: string } | null;
  const { fixedWithRightStyle, isDesktop } = useSidebarLayout();
  const { isMobile, isTablet } = useViewportDetection();
  const heroEnabled = !isMobile && !isTablet;
  const heroRef = useRef<HTMLDivElement>(null);

  const [scrollY, setScrollY] = useState(0);
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Track scroll for parallax effect
  useEffect(() => {
    const handleScroll = () => {
      const scroll = window.scrollY;
      setScrollY(scroll);
      // With the hero, the banner takes over once the hero's text has scrolled
      // up under the app header.
      const hero = heroRef.current;
      setShowStickyBanner(hero ? hero.getBoundingClientRect().bottom < 240 : scroll > 300);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [heroEnabled]);

  // Back goes through history so the page you came from keeps its scroll
  // (PLX-309); opened directly, it goes to where you came from or Home.
  const handleBack = () => {
    if (hasInAppHistory()) navigate(-1);
    else navigate(locationState?.from || '/', { state: restoreScrollState });
  };

  const handleClose = () => {
    navigate('/', { state: restoreScrollState });
  };

  // Desktop hero: one round back button, like the movie, show and season pages.
  const navButtons = (
    <HeroButton label="Go back" onClick={handleBack}>
      <ArrowLeft className="h-5 w-5" />
    </HeroButton>
  );

  return (
    <>
      {/* Fixed Backdrop with Parallax (phones; the hero replaces it on desktop) */}
      {!heroEnabled && (
      <div
        className="fixed top-[var(--app-header-offset)] h-96 sm:h-[32rem] md:h-[36rem] lg:h-[40rem] z-0 overflow-hidden pointer-events-none"
        style={isDesktop ? fixedWithRightStyle : { left: 0, right: 0 }}
      >
        {backdropUrl ? (
          <img
            src={backdropUrl}
            alt=""
            className={`w-full h-full object-cover object-top transition-opacity duration-500 ${
              backdropLoaded ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              transform: `translateY(${-scrollY * 0.3 - 100}px)`,
              transformOrigin: 'center top',
              filter: 'blur(3px)',
            }}
            onLoad={() => setBackdropLoaded(true)}
          />
        ) : (
          <div
            className="w-full h-full bg-gradient-to-br from-gray-800 to-gray-900"
            style={{
              transform: `translateY(${-scrollY * 0.3}px)`,
            }}
          />
        )}
        {/* Gradient overlay */}
        <div
          className="absolute top-0 left-0 right-0 bottom-0 bg-gradient-to-t from-[#1a1a1a] via-[#1a1a1a]/80 via-[#1a1a1a]/50 to-[#1a1a1a]/15"
          style={{
            transform: `translateY(${-scrollY * 0.3}px)`,
            height: '100%',
          }}
        />
      </div>
      )}

      {/* Sticky Banner (the desktop hero brings its own sticky header) */}
      {!heroEnabled && (
      <div
        className={`fixed top-[var(--app-header-offset)] z-[100] bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg transition-all duration-300 hidden lg:block ${
          showStickyBanner ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        style={fixedWithRightStyle}
      >
        <div className="w-full px-3 sm:px-4 lg:px-8 py-2 sm:py-3">
          <div className="flex items-center justify-between min-w-0 gap-2">
            <div className="flex items-center space-x-2 sm:space-x-4 min-w-0 flex-1">
              {/* Mini Profile Photo */}
              <div className="flex-shrink-0">
                {person.profile_path ? (
                  <img
                    src={getPosterUrl(person.profile_path)}
                    alt={person.name}
                    className="w-10 h-14 sm:w-12 sm:h-16 object-cover rounded border border-gray-600"
                  />
                ) : (
                  <div className="w-10 h-14 sm:w-12 sm:h-16 bg-gray-700 rounded border border-gray-600" />
                )}
              </div>

              {/* Person Info - Two Lines with animated vertical position */}
              <div
                className={`flex-1 min-w-0 overflow-hidden flex flex-col transition-all duration-300 ease-out ${
                  isFilmographyBehindHeader ? 'justify-start' : 'justify-center h-14 sm:h-16'
                }`}
              >
                {/* Line 1: Actor name (always visible, shrinks when filmography shows) */}
                <div className="flex items-center gap-2">
                  <h1
                    className={`font-bold text-white truncate transition-all duration-300 ${
                      isFilmographyBehindHeader ? 'text-sm sm:text-base' : 'text-base sm:text-xl'
                    }`}
                  >
                    {person.name}
                  </h1>
                  {person.known_for_department && (
                    <span
                      className={`text-gray-400 whitespace-nowrap transition-all duration-300 ${
                        isFilmographyBehindHeader ? 'text-xs' : 'text-xs sm:text-sm'
                      }`}
                    >
                      · {person.known_for_department}
                    </span>
                  )}
                </div>

                {/* Line 2: Filmography controls - fade in and expand when filmography is behind header */}
                {filmographyFilters && (
                  <div
                    className={`flex items-center mt-1 transition-all duration-300 ease-out overflow-hidden ${
                      isFilmographyBehindHeader
                        ? 'opacity-100 max-h-10'
                        : 'opacity-0 max-h-0 pointer-events-none'
                    }`}
                  >
                    {/* Filmography label */}
                    <div className="flex items-center gap-2 mr-4">
                      <Clapperboard className="w-4 h-4 text-plex-orange flex-shrink-0" />
                      <span className="text-sm text-gray-300 whitespace-nowrap">Filmography</span>
                    </div>

                    {/* Media type pills */}
                    <div className="flex bg-gray-800/50 rounded-full p-0.5 mr-3">
                      <button
                        onClick={() => filmographyFilters.onMediaTypeChange('all')}
                        className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                          filmographyFilters.mediaType === 'all'
                            ? 'bg-plex-orange text-white'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        <LayoutGrid className="w-3 h-3" />
                        <span>All</span>
                      </button>
                      <button
                        onClick={() => filmographyFilters.onMediaTypeChange('movie')}
                        className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                          filmographyFilters.mediaType === 'movie'
                            ? 'bg-plex-orange text-white'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        <Film className="w-3 h-3" />
                        <span>Movies</span>
                      </button>
                      <button
                        onClick={() => filmographyFilters.onMediaTypeChange('tv')}
                        className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                          filmographyFilters.mediaType === 'tv'
                            ? 'bg-plex-orange text-white'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        <Tv className="w-3 h-3" />
                        <span>TV</span>
                      </button>
                    </div>

                    {/* Department dropdown */}
                    {filmographyFilters.availableDepartments.length > 0 && (
                      <div className="relative mr-3">
                        <select
                          value={filmographyFilters.department}
                          onChange={(e) => filmographyFilters.onDepartmentChange(e.target.value)}
                          className="appearance-none bg-gray-800/50 text-gray-300 px-3 py-1 pr-7 rounded-lg border border-gray-700 focus:border-orange-500 focus:outline-none text-xs cursor-pointer"
                        >
                          <option value="all">All Departments</option>
                          {filmographyFilters.availableDepartments.map((dept) => (
                            <option key={dept} value={dept}>
                              {dept}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-500 pointer-events-none" />
                      </div>
                    )}

                    {/* Credits count */}
                    <span className="text-xs text-gray-500 whitespace-nowrap">
                      {filmographyFilters.filteredCount === filmographyFilters.totalCount
                        ? `${filmographyFilters.totalCount} credits`
                        : `${filmographyFilters.filteredCount} of ${filmographyFilters.totalCount}`}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center space-x-1 sm:space-x-2 flex-shrink-0 ml-2 sm:ml-4">
              <button
                onClick={handleBack}
                className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
                title="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                onClick={handleClose}
                className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
                title="Close and go home"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Main Content */}
      {heroEnabled ? (
        <div ref={containerRef} className="relative z-10">
          <div ref={heroRef}>
            {heroReady ? (
              <PersonDetailHero person={person} topActions={navButtons} />
            ) : (
              // Holds the hero's height so the content card doesn't jump.
              <div
                aria-hidden="true"
                data-testid="person-hero-placeholder"
                className="min-h-[calc(var(--app-header-offset,0px)+clamp(460px,min(80vh,62vw),880px))]"
              />
            )}
          </div>

          {/* Content card, matching the movie and show pages */}
          <div className="relative z-20 mx-auto -mt-12 w-[calc(100%-3rem)] max-w-[1680px] rounded-t-3xl border-t border-white/10 bg-white/[0.05] px-4 pb-8 pt-2 shadow-2xl backdrop-blur-2xl sm:px-6 lg:px-8 xl:w-[calc(100%-4rem)]">
            {children}
          </div>
        </div>
      ) : (
      <div ref={containerRef} className="relative z-10">
        {/* Header spacer */}
        <div className="relative h-32 sm:h-40 z-20" />

        {/* Glass Panel Container */}
        <div className="max-w-7xl mx-auto relative z-20 bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl px-4 sm:px-6 lg:px-8 pt-8 pb-8 mt-8">
          {/* Navigation Buttons */}
          <div className="absolute top-4 right-4 flex items-center space-x-2 z-30">
            <button
              onClick={handleBack}
              className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
              title="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              onClick={handleClose}
              className="flex items-center justify-center w-8 h-8 rounded-full border border-white/20 bg-black/40 backdrop-blur-md shadow-lg text-white hover:border-plex-orange/60 hover:text-plex-orange transition-colors duration-200"
              title="Close and go home"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {children}
        </div>
      </div>
      )}
    </>
  );
};

PersonDetailsContainer.displayName = 'PersonDetailsContainer';
