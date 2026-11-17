/**
 * PersonFilmography
 *
 * Unified filmography timeline with filters and infinite scroll.
 * Displays all credits in chronological order with department badges.
 *
 * On-demand enrichment: When mounted, fetches enriched credits with accurate
 * TV episode air dates (instead of show premiere dates).
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { Movie, TVShow, PersonCredits, PersonCredit, PersonDetails } from '../../../shared/types';
import { api } from '../../../shared/utils/api';
import { useFilmographyFilters } from '../hooks/useFilmographyFilters';
import { useFilmographyPlexAvailability } from '../hooks/useFilmographyPlexAvailability';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useTVShowRequests } from '../../tv-shows/contexts/UnifiedTVShowContext';
import { FilmographyFilters } from './FilmographyFilters';
import { FilmographyEntry } from './FilmographyEntry';
import { Loader2, Clapperboard } from 'lucide-react';

/** Filmography filter state exposed to parent */
export interface FilmographyState {
  mediaType: 'all' | 'movie' | 'tv';
  department: string;
  availableDepartments: string[];
  filteredCount: number;
  totalCount: number;
  onMediaTypeChange: (type: 'all' | 'movie' | 'tv') => void;
  onDepartmentChange: (dept: string) => void;
}

interface PersonFilmographyProps {
  /** Person ID for fetching enriched credits */
  personId?: number;
  credits?: PersonCredits;
  className?: string;
  initialLoadCount?: number;
  loadMoreCount?: number;
  /** Person's birth year - used for enrichment API */
  birthYear?: number | null;
  /** Whether rendering inside a drawer */
  isInDrawer?: boolean;
  /** Scroll container ref for drawer mode */
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  /** Callback for navigation within drawer */
  onNavigate?: (
    type: 'movie' | 'tvshow' | 'season' | 'list' | 'person',
    id: number,
    data?: Movie | TVShow | PersonDetails,
    seasonNumber?: number
  ) => void;
  /** Callback when filmography scrolls behind page header */
  onVisibilityChange?: (isBehindHeader: boolean) => void;
  /** Callback to expose filter state to parent */
  onFiltersReady?: (state: FilmographyState) => void;
}

/**
 * Get year from a credit's date
 */
const getCreditYear = (credit: PersonCredit): string => {
  const dateStr = credit.media_type === 'tv' ? credit.first_air_date : credit.release_date;
  if (!dateStr) return '';
  return dateStr.split('-')[0];
};

export const PersonFilmography: React.FC<PersonFilmographyProps> = ({
  personId,
  credits,
  className = '',
  initialLoadCount = 30,
  loadMoreCount = 20,
  birthYear,
  isInDrawer = false,
  scrollContainerRef,
  onNavigate,
  onVisibilityChange,
  onFiltersReady,
}) => {
  const [displayCount, setDisplayCount] = useState(initialLoadCount);
  const [enrichedCredits, setEnrichedCredits] = useState<PersonCredits | null>(null);
  const [isEnriching, setIsEnriching] = useState(false);

  // Silence unused variable warning - isEnriching available for future UI indicators
  void isEnriching;

  // Fetch enriched credits on-demand when component mounts
  useEffect(() => {
    if (!personId || !credits) return;

    // Check if credits have any TV shows that need enrichment
    const hasTvCredits = [...(credits.cast || []), ...(credits.crew || [])].some(
      c => c.media_type === 'tv'
    );

    if (!hasTvCredits) {
      // No TV credits to enrich
      return;
    }

    let cancelled = false;
    setIsEnriching(true);

    api.getEnrichedCredits(personId, birthYear)
      .then((data: PersonCredits) => {
        if (!cancelled) {
          setEnrichedCredits(data);
        }
      })
      .catch((error: Error) => {
        console.error('Failed to fetch enriched credits:', error);
        // Keep using original credits on error
      })
      .finally(() => {
        if (!cancelled) {
          setIsEnriching(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [personId, credits, birthYear]);

  // Use enriched credits if available, otherwise fall back to original
  const effectiveCredits = enrichedCredits || credits;

  const {
    filters,
    setMediaType,
    setDepartment,
    availableDepartments,
    filteredCredits,
    totalCount,
    filteredCount,
  } = useFilmographyFilters({ credits: effectiveCredits, birthYear: null }); // birthYear filtering done server-side now

  // Expose filter state to parent for sticky header integration
  useEffect(() => {
    if (onFiltersReady && totalCount > 0) {
      onFiltersReady({
        mediaType: filters.mediaType,
        department: filters.department,
        availableDepartments,
        filteredCount,
        totalCount,
        onMediaTypeChange: (type) => {
          setMediaType(type);
          setDisplayCount(initialLoadCount);
        },
        onDepartmentChange: (dept) => {
          setDepartment(dept);
          setDisplayCount(initialLoadCount);
        },
      });
    }
  }, [
    onFiltersReady,
    filters.mediaType,
    filters.department,
    availableDepartments,
    filteredCount,
    totalCount,
    setMediaType,
    setDepartment,
    initialLoadCount,
  ]);

  // Reset display count when filters change
  const handleMediaTypeChange = useCallback(
    (type: 'all' | 'movie' | 'tv') => {
      setMediaType(type);
      setDisplayCount(initialLoadCount);
    },
    [setMediaType, initialLoadCount]
  );

  const handleDepartmentChange = useCallback(
    (dept: string) => {
      setDepartment(dept);
      setDisplayCount(initialLoadCount);
    },
    [setDepartment, initialLoadCount]
  );

  // Credits to display (limited by displayCount)
  const displayedCredits = useMemo(() => {
    return filteredCredits.slice(0, displayCount);
  }, [filteredCredits, displayCount]);

  // Group credits by year for sticky year headers
  const creditsByYear = useMemo(() => {
    const groups: Array<{ year: string; credits: PersonCredit[] }> = [];
    let currentGroup: { year: string; credits: PersonCredit[] } | null = null;

    for (const credit of displayedCredits) {
      const year = getCreditYear(credit) || '—';

      if (!currentGroup || currentGroup.year !== year) {
        currentGroup = { year, credits: [] };
        groups.push(currentGroup);
      }
      currentGroup.credits.push(credit);
    }

    return groups;
  }, [displayedCredits]);

  // Check Plex availability for displayed credits
  const { availabilityMap: plexAvailabilityMap } = useFilmographyPlexAvailability(
    displayedCredits,
    { enabled: displayedCredits.length > 0 }
  );

  // Request status comes from the app-wide request contexts, which are already
  // loaded. PERSON_CREDIT_FIELDS deliberately omits requestStatus (it costs a
  // database query per credit), so deriving it here keeps the badge working
  // without another round trip.
  const { getMovieRequestStatus, getMovieReadySources } = useRequests();
  const { getTVShowRequestStatus } = useTVShowRequests();

  const hasMore = displayCount < filteredCredits.length;

  const loadMore = useCallback(() => {
    setDisplayCount((prev) => Math.min(prev + loadMoreCount, filteredCredits.length));
  }, [loadMoreCount, filteredCredits.length]);

  // Infinite scroll: IntersectionObserver to auto-load more when sentinel is visible
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Trigger ref for detecting when filmography scrolls behind page header
  const stickyTriggerRef = useRef<HTMLDivElement>(null);
  
  // Refs for first and last year groups to position the timeline line
  const firstYearRef = useRef<HTMLDivElement>(null);
  const lastYearRef = useRef<HTMLDivElement>(null);
  const lastEntryRef = useRef<HTMLDivElement>(null);
  const [lineTop, setLineTop] = useState<number | null>(null);
  const [lineBottom, setLineBottom] = useState<number | null>(null);

  // Calculate line position based on first and last year positions, and last entry
  useEffect(() => {
    if (!firstYearRef.current || !lastYearRef.current || creditsByYear.length === 0) {
      setLineTop(null);
      setLineBottom(null);
      return;
    }

    const updateLinePosition = () => {
      const firstYear = firstYearRef.current;
      const lastYear = lastYearRef.current;
      const lastEntry = lastEntryRef.current;
      const container = firstYear?.parentElement;
      
      if (!firstYear || !lastYear || !container) return;

      // Get positions relative to container
      const containerRect = container.getBoundingClientRect();

      // Calculate top: bottom of first year's text (the year grouping label)
      const firstYearTextDiv = firstYear.querySelector('div[class*="sticky"]');
      if (firstYearTextDiv) {
        const firstYearTextRect = firstYearTextDiv.getBoundingClientRect();
        // Position relative to container top - use the text bottom position
        const topOffset = firstYearTextRect.bottom - containerRect.top;
        setLineTop(topOffset);
      }

      // Calculate bottom: end at the last horizontal line (center of last entry)
      if (lastEntry) {
        const lastEntryRect = lastEntry.getBoundingClientRect();
        // Distance from last entry center to container bottom
        const entryCenterY = lastEntryRect.top + lastEntryRect.height / 2;
        const bottomOffset = containerRect.bottom - entryCenterY;
        setLineBottom(bottomOffset);
      } else {
        // Fallback: use last year's text top if no entry ref available
        const lastYearTextDiv = lastYear.querySelector('div[class*="sticky"]');
        if (lastYearTextDiv) {
          const lastYearTextRect = lastYearTextDiv.getBoundingClientRect();
          const bottomOffset = containerRect.bottom - lastYearTextRect.top;
          setLineBottom(bottomOffset);
        }
      }
    };

    // Initial calculation with delay to ensure layout is complete
    const timeoutId = setTimeout(updateLinePosition, 50);

    // Update on resize and scroll (to handle sticky positioning changes)
    window.addEventListener('resize', updateLinePosition);
    window.addEventListener('scroll', updateLinePosition, { passive: true });

    return () => {
      window.removeEventListener('resize', updateLinePosition);
      window.removeEventListener('scroll', updateLinePosition);
      clearTimeout(timeoutId);
    };
  }, [creditsByYear]);

  // Detect when filmography scrolls behind page header
  useEffect(() => {
    if (!onVisibilityChange) return;

    const checkVisibility = () => {
      const trigger = stickyTriggerRef.current;
      if (!trigger) return;

      // Get the trigger element's position relative to viewport
      const rect = trigger.getBoundingClientRect();

      // In drawer mode, trigger when filmography title approaches drawer header (~140px)
      // On page, threshold is header (~64px) + banner (~72px) = ~136px
      const headerThreshold = isInDrawer ? 140 : 136;

      // When the trigger's top is at or above the header threshold, filmography is behind header
      const isBehind = rect.top <= headerThreshold;
      onVisibilityChange(isBehind);
    };

    // In drawer mode, listen to the scroll container; otherwise use window
    const scrollTarget = isInDrawer && scrollContainerRef?.current
      ? scrollContainerRef.current
      : window;

    scrollTarget.addEventListener('scroll', checkVisibility, { passive: true });
    // Initial check
    checkVisibility();

    return () => {
      scrollTarget.removeEventListener('scroll', checkVisibility);
    };
  }, [onVisibilityChange, isInDrawer, scrollContainerRef]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting && hasMore && !isLoadingMore) {
          setIsLoadingMore(true);
          // Small delay for smoother UX and to prevent rapid-fire loading
          setTimeout(() => {
            loadMore();
            setIsLoadingMore(false);
          }, 150);
        }
      },
      {
        // Use viewport as root (null) since content scrolls with page
        root: null,
        // Trigger when sentinel is 200px from entering viewport
        rootMargin: '200px',
        threshold: 0,
      }
    );

    observer.observe(sentinel);

    return () => {
      observer.disconnect();
    };
  }, [hasMore, loadMore, isLoadingMore]);

  if (!credits || totalCount === 0) {
    return (
      <section className={className}>
        <div className="flex items-center space-x-3 mb-4">
          <div className="flex items-center space-x-2 min-w-0">
            <Clapperboard className="h-6 w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-xl sm:text-2xl font-bold text-white truncate">Filmography</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
        <p className="text-gray-500">No credits available.</p>
      </section>
    );
  }

  return (
    <section className={className}>
      {/* Trigger element for detecting when filmography scrolls behind page header */}
      <div ref={stickyTriggerRef} className="h-0 w-full" aria-hidden="true" />

      {/* Section header with icon and orange separator - NOT sticky in drawer */}
      {!isInDrawer && (
        <div className="flex items-center space-x-3 mb-3">
          <div className="flex items-center space-x-2 min-w-0">
            <Clapperboard className="h-6 w-6 text-plex-orange flex-shrink-0" />
            <h2 className="text-xl sm:text-2xl font-bold text-white truncate">Filmography</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
      )}

      {/* In drawer mode: compact title that scrolls away */}
      {isInDrawer && (
        <div className="flex items-center space-x-3 mb-3">
          <div className="flex items-center space-x-2 min-w-0">
            <Clapperboard className="h-5 w-5 text-plex-orange flex-shrink-0" />
            <h2 className="text-lg font-bold text-white truncate">Filmography</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
      )}

      {/* Filters - sticky in drawer mode (only filters, not title) */}
      <div
        className={
          isInDrawer
            ? 'sticky top-[66px] z-20 bg-[#1a1a1a] -mx-4 px-4 sm:-mx-6 sm:px-6 pt-2 pb-1'
            : ''
        }
      >
        <FilmographyFilters
          mediaType={filters.mediaType}
          department={filters.department}
          availableDepartments={availableDepartments}
          onMediaTypeChange={handleMediaTypeChange}
          onDepartmentChange={handleDepartmentChange}
          filteredCount={filteredCount}
          totalCount={totalCount}
        />
      </div>

      {/* Timeline content - scrolls with page (no internal scroll container) */}
      {filteredCount === 0 ? (
        <p className="text-gray-500 py-4">No credits match the current filters.</p>
      ) : (
        <>
          {/* Year groups with sticky year labels and vertical timeline */}
          <div className="relative overflow-visible">
            {/* Vertical timeline line - starts at bottom of first year, ends at last horizontal line */}
            {creditsByYear.length > 0 && lineTop !== null && lineBottom !== null && (
              <div
                className="absolute w-px bg-plex-orange/50 left-[calc(1.375rem-0.5px)] md:left-[calc(1.875rem-0.5px)]"
                style={{
                  top: `${lineTop}px`,
                  bottom: `${lineBottom}px`,
                }}
              />
            )}

            {creditsByYear.map(({ year, credits }, yearIndex) => {
              const isFirstYear = yearIndex === 0;
              const isLastYear = yearIndex === creditsByYear.length - 1;
              
              return (
              <div 
                key={year} 
                className="flex items-start relative overflow-visible"
                ref={isFirstYear ? firstYearRef : isLastYear ? lastYearRef : undefined}
              >
                {/* Sticky year column - self-start prevents flex stretch, enabling sticky */}
                <div
                  className="sticky self-start w-12 md:w-16 flex-shrink-0 pt-3 pr-3 relative z-10 flex items-center justify-center"
                  style={{
                    // In drawer: below filter controls (66px header + ~44px filters)
                    // On page: below app header + banner
                    top: isInDrawer ? '110px' : 'calc(var(--app-header-offset) + 82px)',
                  }}
                >
                  {/* Year text with background to cover the line, centered on the vertical line */}
                  <span className="text-gray-500 text-base font-medium tabular-nums relative bg-[#1a1a1a] px-1 inline-block">
                    {year}
                  </span>
                </div>

                {/* Credits column */}
                <div className="flex-1 min-w-0 divide-y divide-gray-800/50 ml-[3px] relative overflow-visible">
                  {credits.map((credit, creditIndex) => {
                    // Merge Plex availability and request status into the credit.
                    // Both keys must be snake_case -- FilmographyEntry reads
                    // credit.is_available_on_plex / credit.request_status.
                    const creditKey = `${credit.media_type}-${credit.id}`;
                    const isAvailableOnPlex = plexAvailabilityMap.get(creditKey);
                    // 'ready' is display-only: a wanted movie with a source found (PLX-356).
                    const requestStatus = credit.media_type === 'tv'
                      ? getTVShowRequestStatus(credit.id)
                      : getMovieReadySources(credit.id)
                        ? 'ready'
                        : getMovieRequestStatus(credit.id);
                    const enrichedCredit =
                      isAvailableOnPlex !== undefined || requestStatus
                        ? {
                            ...credit,
                            ...(isAvailableOnPlex !== undefined && {
                              is_available_on_plex: isAvailableOnPlex,
                            }),
                            ...(requestStatus && { request_status: requestStatus }),
                          }
                        : credit;

                    // Check if this is the last entry in the last year group
                    const isLastEntry = isLastYear && creditIndex === credits.length - 1;

                    return (
                      <div 
                        key={`${credit.media_type}-${credit.id}-${credit.character || credit.job || ''}`} 
                        className="relative"
                        ref={isLastEntry ? lastEntryRef : undefined}
                      >
                        {/* Horizontal line from vertical timeline to poster */}
                        {/* Positioned relative to entry wrapper div */}
                        {/* Mobile: vertical line at 21.5px, year column 48px, credits at 51px, so vertical line at -29.5px */}
                        {/* Desktop: vertical line at 29.5px, year column 64px, credits at 67px, so vertical line at -37.5px */}
                        {/* Line extends from vertical line to just before poster edge (position 0) with gradient fade */}
                        <div
                          className="absolute h-px left-[-28px] w-[23px] md:left-[-37px] md:w-[32px]"
                          style={{
                            top: '50%',
                            transform: 'translateY(-50%)',
                            pointerEvents: 'none',
                            zIndex: 1,
                            background: 'linear-gradient(to right, rgba(229, 160, 13, 0.5), rgba(229, 160, 13, 0.5) 70%, transparent)',
                          }}
                        />
                        <FilmographyEntry
                          credit={enrichedCredit}
                          showYear={false}
                          isInDrawer={isInDrawer}
                          onNavigate={onNavigate}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })}
          </div>

          {/* Infinite scroll sentinel and loading indicator */}
          {hasMore && (
            <div ref={sentinelRef} className="py-6 flex flex-col items-center justify-center gap-2">
              <Loader2 className="w-5 h-5 text-gray-500 animate-spin" />
              <span className="text-gray-500 text-sm">
                Loading more... ({filteredCredits.length - displayCount} remaining)
              </span>
            </div>
          )}
        </>
      )}

    </section>
  );
};

PersonFilmography.displayName = 'PersonFilmography';
