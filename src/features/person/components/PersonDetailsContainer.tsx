/**
 * PersonDetailsContainer
 *
 * Desktop layout container with parallax backdrop and glass panel.
 * Provides the visual structure matching MovieDetailsContainer.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, X, Clapperboard, LayoutGrid, Film, Tv, ChevronDown } from 'lucide-react';
import { PersonDetails } from '../../../shared/types';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { FilmographyState } from './PersonFilmography';
import { getPosterUrl } from '../../../shared/utils/posterUtils';

interface PersonDetailsContainerProps {
  person: PersonDetails;
  backdropUrl: string | null;
  children: React.ReactNode;
  /** Whether the filmography section has scrolled behind the page header */
  isFilmographyBehindHeader?: boolean;
  /** Current filmography filter state */
  filmographyFilters?: FilmographyState | null;
}

export const PersonDetailsContainer: React.FC<PersonDetailsContainerProps> = ({
  person,
  backdropUrl,
  children,
  isFilmographyBehindHeader = false,
  filmographyFilters,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as { from?: string } | null;
  const { fixedWithRightStyle, isDesktop } = useSidebarLayout();

  const [scrollY, setScrollY] = useState(0);
  const [backdropLoaded, setBackdropLoaded] = useState(false);
  const [showStickyBanner, setShowStickyBanner] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Track scroll for parallax effect
  useEffect(() => {
    const handleScroll = () => {
      const scroll = window.scrollY;
      setScrollY(scroll);
      setShowStickyBanner(scroll > 300);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleBack = () => {
    if (locationState?.from) {
      navigate(locationState.from);
    } else {
      navigate(-1);
    }
  };

  const handleClose = () => {
    navigate('/');
  };

  return (
    <>
      {/* Fixed Backdrop with Parallax */}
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

      {/* Sticky Banner */}
      <div
        className={`fixed top-[var(--app-header-offset)] z-[100] bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg transition-all duration-300 hidden lg:block ${
          showStickyBanner ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0'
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
                className="flex items-center justify-center w-8 h-8 bg-black/60 backdrop-blur-md rounded-lg border border-white/20 shadow-lg text-white hover:text-orange-500 hover:bg-black/80 transition-all duration-200"
                title="Go back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                onClick={handleClose}
                className="flex items-center justify-center w-8 h-8 bg-black/60 backdrop-blur-md rounded-lg border border-white/20 shadow-lg text-white hover:text-orange-500 hover:bg-black/80 transition-all duration-200"
                title="Close and go home"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div ref={containerRef} className="relative z-10">
        {/* Header spacer */}
        <div className="relative h-32 sm:h-40 z-20" />

        {/* Glass Panel Container */}
        <div className="max-w-7xl mx-auto relative z-20 bg-white/[0.05] backdrop-blur-2xl rounded-t-3xl border-t border-white/10 shadow-2xl px-4 sm:px-6 lg:px-8 pt-8 pb-8 mt-8">
          {/* Navigation Buttons */}
          <div className="absolute top-4 right-4 flex items-center space-x-2 z-30">
            <button
              onClick={handleBack}
              className="flex items-center justify-center w-8 h-8 bg-black/60 backdrop-blur-md rounded-lg border border-white/20 shadow-lg text-white hover:text-orange-500 hover:bg-black/80 transition-all duration-200"
              title="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              onClick={handleClose}
              className="flex items-center justify-center w-8 h-8 bg-black/60 backdrop-blur-md rounded-lg border border-white/20 shadow-lg text-white hover:text-orange-500 hover:bg-black/80 transition-all duration-200"
              title="Close and go home"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {children}
        </div>
      </div>
    </>
  );
};

PersonDetailsContainer.displayName = 'PersonDetailsContainer';
