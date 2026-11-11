import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { FeaturedMovies, FeaturedMoviesRef } from '../../movies/components/FeaturedMovies';
import { FeaturedTVShows, FeaturedTVShowsRef } from '../../tv-shows/components/FeaturedTVShows';
import { InTheatersMovies, InTheatersMoviesRef } from '../../movies/components/InTheatersMovies';
import StreamingMovies, { StreamingMoviesRef } from '../../movies/components/StreamingMovies';
import StreamingTVShows, { StreamingTVShowsRef } from '../../tv-shows/components/StreamingTVShows';
import { CuratedListsPromo } from '../../search/components/CuratedListsPromo';
import { PinnedListSection, PinnedListSectionRef } from '../components/PinnedListSection';
import { PopularPeopleSection, PopularPeopleSectionRef } from '../components/PopularPeopleSection';
import { ForYouShelves } from '../../personalization/components/ForYouShelves';
import { MovieSearch } from '../../movies/components/MovieSearch';
import { SearchResultsRenderer, SearchResultsData } from '../../search/components/SearchResultsRenderer';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { useSectionConfig } from '../../settings/hooks/useSectionConfig';
import { useSearch } from '../../../shared/contexts/SearchContext';
import { useHeaderSearch } from '../../../shared/contexts/HeaderSearchContext';
import { useHeaderHeightDetailed } from '../../../shared/hooks/useHeaderHeight';
import { StickyHeaderProvider, useStickyHeaderContext } from '../../../shared/contexts/StickyHeaderContext';
import { StickyHeader } from '../../../shared/components/ui/StickyHeader';
import { Film, LocalActivity, TvGen, List, Search, Pin, Users } from '../../../shared/components/ui/icons';
import { ChartBarIcon as BarChart3 } from '@heroicons/react/24/outline';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { useUI } from '../../../shared/contexts/UIContext';
import { CompactHeaderSearch as DiscoverCompactHeaderSearch } from '../../search/components/CompactHeaderSearch';
import type { ExposedSearchState } from '../../search/components/MovieSearchContainer';

/**
 * Discover Page - Shows discovery sections for browsing movies and TV shows
 *
 * This page contains the discovery sections:
 * - Featured/Trending Movies
 * - Featured/Trending TV Shows
 * - In Theaters Movies
 * - Streaming Movies
 * - Streaming TV Shows
 *
 * Uses the same layout pattern as the homepage for consistency.
 */

interface PinnedListInfo {
  id: number;
  name: string;
  sectionId: string;
}

interface DiscoverStickyHeadersProps {
  onRefreshFeaturedMovies: () => Promise<void>;
  onRefreshFeaturedTV: () => Promise<void>;
  onRefreshPopularPeople: () => Promise<void>;
  onRefreshInTheaters: () => Promise<void>;
  onRefreshStreamingMovies: () => Promise<void>;
  onRefreshStreamingTV: () => Promise<void>;
  isRefreshingFeaturedMovies: boolean;
  isRefreshingFeaturedTV: boolean;
  isRefreshingPopularPeople: boolean;
  isRefreshingInTheaters: boolean;
  isRefreshingStreamingMovies: boolean;
  isRefreshingStreamingTV: boolean;
  hasSearchResults: boolean;
  pinnedLists: PinnedListInfo[];
  onRefreshPinnedList: (listId: number) => Promise<void>;
  refreshingPinnedLists: Set<number>;
}

const DiscoverStickyHeaders: React.FC<DiscoverStickyHeadersProps> = ({
  onRefreshFeaturedMovies,
  onRefreshFeaturedTV,
  onRefreshPopularPeople,
  onRefreshInTheaters,
  onRefreshStreamingMovies,
  onRefreshStreamingTV,
  isRefreshingFeaturedMovies,
  isRefreshingFeaturedTV,
  isRefreshingPopularPeople,
  isRefreshingInTheaters,
  isRefreshingStreamingMovies,
  isRefreshingStreamingTV,
  hasSearchResults,
  pinnedLists,
  onRefreshPinnedList,
  refreshingPinnedLists
}) => {
  const { activeSection } = useStickyHeaderContext();
  const { getSectionTitle } = useSectionConfig();
  const { isMobile, isTablet } = useViewportDetection();
  const { modals: { openCollectionsDrawer } } = useUI();
  const isMobileOrTablet = isMobile || isTablet;

  return (
    <>
      {/* Search Results Sticky Header */}
      <StickyHeader
        icon={Search}
        title="Search Results"
        isSticky={activeSection === 'search-results'}
        shouldShow={hasSearchResults && activeSection === 'search-results'}
        headerRef={{ current: null }}
        sectionId="search-results"
      />
      <StickyHeader
        icon={LocalActivity}
        title={getSectionTitle('featured-movies')}
        isSticky={activeSection === 'featured-movies'}
        shouldShow={activeSection === 'featured-movies'}
        headerRef={{ current: null }}
        onRefresh={onRefreshFeaturedMovies}
        isRefreshing={isRefreshingFeaturedMovies}
        sectionId="featured-movies"
      />
      <StickyHeader
        icon={TvGen}
        title={getSectionTitle('featured-tv')}
        isSticky={activeSection === 'featured-tv'}
        shouldShow={activeSection === 'featured-tv'}
        headerRef={{ current: null }}
        onRefresh={onRefreshFeaturedTV}
        isRefreshing={isRefreshingFeaturedTV}
        sectionId="featured-tv"
      />
      <StickyHeader
        icon={Users}
        title={getSectionTitle('popular-people')}
        isSticky={activeSection === 'popular-people'}
        shouldShow={activeSection === 'popular-people'}
        headerRef={{ current: null }}
        onRefresh={onRefreshPopularPeople}
        isRefreshing={isRefreshingPopularPeople}
        sectionId="popular-people"
      />
      <StickyHeader
        icon={Film}
        title={getSectionTitle('in-theaters')}
        isSticky={activeSection === 'in-theaters'}
        shouldShow={activeSection === 'in-theaters'}
        headerRef={{ current: null }}
        onRefresh={onRefreshInTheaters}
        isRefreshing={isRefreshingInTheaters}
        sectionId="in-theaters"
      />
      <StickyHeader
        icon={BarChart3}
        title={getSectionTitle('streaming-movies')}
        isSticky={activeSection === 'streaming-movies'}
        shouldShow={activeSection === 'streaming-movies'}
        headerRef={{ current: null }}
        onRefresh={onRefreshStreamingMovies}
        isRefreshing={isRefreshingStreamingMovies}
        sectionId="streaming-movies"
      />
      <StickyHeader
        icon={BarChart3}
        title={getSectionTitle('streaming-tv')}
        isSticky={activeSection === 'streaming-tv'}
        shouldShow={activeSection === 'streaming-tv'}
        headerRef={{ current: null }}
        onRefresh={onRefreshStreamingTV}
        isRefreshing={isRefreshingStreamingTV}
        sectionId="streaming-tv"
      />
      <StickyHeader
        icon={List}
        title={getSectionTitle('curated-lists-promo')}
        isSticky={activeSection === 'curated-lists-promo'}
        shouldShow={activeSection === 'curated-lists-promo'}
        headerRef={{ current: null }}
        to={isMobileOrTablet ? undefined : "/list"}
        onClick={isMobileOrTablet ? openCollectionsDrawer : undefined}
        sectionId="curated-lists-promo"
      />
      {/* Dynamic Pinned List Sticky Headers */}
      {pinnedLists.map((pinnedList) => (
        <StickyHeader
          key={pinnedList.sectionId}
          icon={Pin}
          title={pinnedList.name}
          isSticky={activeSection === pinnedList.sectionId}
          shouldShow={activeSection === pinnedList.sectionId}
          headerRef={{ current: null }}
          to={`/list/${pinnedList.id}`}
          onRefresh={() => onRefreshPinnedList(pinnedList.id)}
          isRefreshing={refreshingPinnedLists.has(pinnedList.id)}
          sectionId={pinnedList.sectionId}
        />
      ))}
    </>
  );
};

export const DiscoverPage: React.FC = () => {
  const {
    isTrendingMoviesEnabled,
    isFeaturedTVShowsEnabled,
    isInTheatersEnabled,
    isStreamingMoviesEnabled,
    isStreamingTVShowsEnabled,
    isCuratedListsPromoEnabled,
    isForYouEnabled,
    loading: settingsLoading
  } = useSettings();

  const {
    sectionConfig,
    loading: sectionConfigLoading,
    isSectionEnabled,
    getSectionTitle
  } = useSectionConfig();

  // Search state
  const [hasSearchResults, setHasSearchResults] = useState(false);
  const [isSearchSticky, setIsSearchSticky] = useState(false);
  const [inlineSearchOpacity, setInlineSearchOpacity] = useState(1);
  const [searchResults, setSearchResults] = useState<SearchResultsData | null>(null);
  const [exposedSearchState, setExposedSearchState] = useState<ExposedSearchState | null>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const { clearSearchRef } = useSearch();
  const { setHeaderSearchContent, setSearchInHeader } = useHeaderSearch();
  const { isDesktop } = useViewportDetection();
  const { baseHeaderHeight } = useHeaderHeightDetailed();

  // Refs for component refresh methods
  const featuredMoviesRef = useRef<FeaturedMoviesRef>(null);
  const featuredTVRef = useRef<FeaturedTVShowsRef>(null);
  const popularPeopleRef = useRef<PopularPeopleSectionRef>(null);
  const inTheatersRef = useRef<InTheatersMoviesRef>(null);
  const streamingMoviesRef = useRef<StreamingMoviesRef>(null);
  const streamingTVRef = useRef<StreamingTVShowsRef>(null);

  // Refs for pinned list sections (stored in a Map by list ID)
  const pinnedListRefsMap = useRef<Map<number, PinnedListSectionRef>>(new Map());

  // Refresh state
  const [isRefreshingFeaturedMovies, setIsRefreshingFeaturedMovies] = useState(false);
  const [isRefreshingFeaturedTV, setIsRefreshingFeaturedTV] = useState(false);
  const [isRefreshingPopularPeople, setIsRefreshingPopularPeople] = useState(false);
  const [isRefreshingInTheaters, setIsRefreshingInTheaters] = useState(false);
  const [isRefreshingStreamingMovies, setIsRefreshingStreamingMovies] = useState(false);
  const [isRefreshingStreamingTV, setIsRefreshingStreamingTV] = useState(false);
  const [refreshingPinnedLists, setRefreshingPinnedLists] = useState<Set<number>>(new Set());

  // Refresh handlers
  const handleRefreshFeaturedMovies = useCallback(async () => {
    setIsRefreshingFeaturedMovies(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = featuredMoviesRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh featured movies:', error);
    } finally {
      setIsRefreshingFeaturedMovies(false);
    }
  }, []);

  const handleRefreshFeaturedTV = useCallback(async () => {
    setIsRefreshingFeaturedTV(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = featuredTVRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh featured TV:', error);
    } finally {
      setIsRefreshingFeaturedTV(false);
    }
  }, []);

  const handleRefreshPopularPeople = useCallback(async () => {
    setIsRefreshingPopularPeople(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = popularPeopleRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh popular people:', error);
    } finally {
      setIsRefreshingPopularPeople(false);
    }
  }, []);

  const handleRefreshInTheaters = useCallback(async () => {
    setIsRefreshingInTheaters(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = inTheatersRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh in theaters:', error);
    } finally {
      setIsRefreshingInTheaters(false);
    }
  }, []);

  const handleRefreshStreamingMovies = useCallback(async () => {
    setIsRefreshingStreamingMovies(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = streamingMoviesRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh streaming movies:', error);
    } finally {
      setIsRefreshingStreamingMovies(false);
    }
  }, []);

  const handleRefreshStreamingTV = useCallback(async () => {
    setIsRefreshingStreamingTV(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = streamingTVRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh streaming TV:', error);
    } finally {
      setIsRefreshingStreamingTV(false);
    }
  }, []);

  const handleRefreshPinnedList = useCallback(async (listId: number) => {
    setRefreshingPinnedLists(prev => new Set(prev).add(listId));
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const pinnedListRef = pinnedListRefsMap.current.get(listId);
      const refreshPromise = pinnedListRef?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error(`Failed to refresh pinned list ${listId}:`, error);
    } finally {
      setRefreshingPinnedLists(prev => {
        const next = new Set(prev);
        next.delete(listId);
        return next;
      });
    }
  }, []);

  // Search handlers
  const handleSearchStateChange = useCallback((hasResults: boolean) => {
    setHasSearchResults(hasResults);
  }, []);

  const handleSearchResults = useCallback((results: SearchResultsData) => {
    setSearchResults(results);
  }, []);

  const handleSearchStateExpose = useCallback((state: ExposedSearchState | null) => {
    setExposedSearchState(state);
  }, []);

  // Scroll detection with fade effect for inline search controls
  useEffect(() => {
    const fadeZone = 60; // px before threshold where fade begins

    const handleStickyScroll = () => {
      if (!searchContainerRef.current) return;
      const rect = searchContainerRef.current.getBoundingClientRect();
      const isBehind = rect.top <= baseHeaderHeight;
      setIsSearchSticky(isBehind);

      // Fade inline search controls as they pass behind the header
      if (window.scrollY < 10) {
        setInlineSearchOpacity(1);
      } else {
        const distancePastHeader = baseHeaderHeight - rect.top;
        if (distancePastHeader <= 0) {
          setInlineSearchOpacity(1);
        } else if (distancePastHeader < fadeZone) {
          setInlineSearchOpacity(1 - distancePastHeader / fadeZone);
        } else {
          setInlineSearchOpacity(0);
        }
      }
    };

    let ticking = false;
    const throttledStickyScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          handleStickyScroll();
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', throttledStickyScroll, { passive: true });
    handleStickyScroll();

    return () => {
      window.removeEventListener('scroll', throttledStickyScroll);
    };
  }, [baseHeaderHeight]);

  // Inject compact search controls into header when scrolled past
  useEffect(() => {
    if (!isDesktop) {
      setSearchInHeader(false);
      setHeaderSearchContent(null);
      return;
    }

    if (isSearchSticky && exposedSearchState) {
      setSearchInHeader(true);
      setHeaderSearchContent(
        <DiscoverCompactHeaderSearch state={exposedSearchState} />
      );
    } else {
      setSearchInHeader(false);
    }
  }, [isSearchSticky, isDesktop, exposedSearchState, setSearchInHeader, setHeaderSearchContent]);

  // Clean up header content on unmount
  useEffect(() => {
    return () => {
      setSearchInHeader(false);
      setHeaderSearchContent(null);
    };
  }, [setSearchInHeader, setHeaderSearchContent]);

  // Define base discover page sections (non-pinned)
  const baseDiscoverSections = useMemo(
    () => ['for-you', 'featured-movies', 'featured-tv', 'popular-people', 'in-theaters', 'streaming-movies', 'streaming-tv', 'curated-lists-promo'],
    []
  );

  // Compute dynamic section order that includes pinned lists from section config
  const discoverSectionOrder = useMemo(() => {
    if (!sectionConfig?.sectionOrder) return baseDiscoverSections;

    // Filter the persisted order to only include discover page sections and pinned lists
    const filtered = sectionConfig.sectionOrder.filter(sectionId =>
      baseDiscoverSections.includes(sectionId) || sectionId.startsWith('pinned-list-')
    );

    // If the persisted order predates for-you (migration not yet run), prepend
    // it so users still see the personalized shelves.
    if (!filtered.includes('for-you')) {
      return ['for-you', ...filtered];
    }
    return filtered;
  }, [sectionConfig?.sectionOrder, baseDiscoverSections]);

  // Extract pinned list info for sticky headers
  const pinnedLists = useMemo((): PinnedListInfo[] => {
    if (!sectionConfig?.sectionOrder || !sectionConfig?.sectionTitles) return [];

    return sectionConfig.sectionOrder
      .filter(sectionId => sectionId.startsWith('pinned-list-'))
      .map(sectionId => ({
        id: parseInt(sectionId.replace('pinned-list-', '')),
        name: sectionConfig.sectionTitles[sectionId] || 'Pinned List',
        sectionId
      }));
  }, [sectionConfig?.sectionOrder, sectionConfig?.sectionTitles]);

  return (
    <StickyHeaderProvider>
      <div className="min-h-screen pb-32 sm:pb-24">
        {/* Centralized Sticky Headers */}
        <DiscoverStickyHeaders
          onRefreshFeaturedMovies={handleRefreshFeaturedMovies}
          onRefreshFeaturedTV={handleRefreshFeaturedTV}
          onRefreshPopularPeople={handleRefreshPopularPeople}
          onRefreshInTheaters={handleRefreshInTheaters}
          onRefreshStreamingMovies={handleRefreshStreamingMovies}
          onRefreshStreamingTV={handleRefreshStreamingTV}
          isRefreshingFeaturedMovies={isRefreshingFeaturedMovies}
          isRefreshingFeaturedTV={isRefreshingFeaturedTV}
          isRefreshingPopularPeople={isRefreshingPopularPeople}
          isRefreshingInTheaters={isRefreshingInTheaters}
          isRefreshingStreamingMovies={isRefreshingStreamingMovies}
          isRefreshingStreamingTV={isRefreshingStreamingTV}
          hasSearchResults={hasSearchResults}
          pinnedLists={pinnedLists}
          onRefreshPinnedList={handleRefreshPinnedList}
          refreshingPinnedLists={refreshingPinnedLists}
        />

        {/* Top spacer for fixed header */}
        <div className="w-full" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }} />

        {/* Search Container Reference Point */}
        <div ref={searchContainerRef} className="relative">
          {/* Inline Search Container - hidden on mobile/tablet where search is in drawer */}
          <div
            className="hidden lg:block relative bg-transparent"
            style={{ opacity: inlineSearchOpacity, transition: 'opacity 150ms ease-out' }}
          >
            <div className="w-full px-4 sm:px-6 lg:px-8 pt-4 pb-2">
              <MovieSearch
                renderSearchOnly={true}
                onSearchStateChange={handleSearchStateChange}
                onSearchResults={handleSearchResults}
                onClearSearchRef={clearSearchRef}
                onSearchStateExpose={handleSearchStateExpose}
              />
            </div>
          </div>

          {/* Content Section */}
          <div className={`w-full pl-4 sm:pl-6 lg:pl-8 ${hasSearchResults ? 'pr-4 sm:pr-6 lg:pr-8' : ''} lg:pt-6 min-h-screen`}>
            {/* Search Results */}
            {hasSearchResults && searchResults && (
              <div className="relative z-0">
                <SearchResultsRenderer searchResults={searchResults} />
              </div>
            )}

            {/* Only show discovery sections if no search results */}
            {!hasSearchResults && (
              <div className="space-y-8">
                {/* Render sections in order */}
                {!settingsLoading && !sectionConfigLoading && sectionConfig &&
                  discoverSectionOrder.map((sectionId) => {
                    // Check if the section should be shown
                    const shouldShow = (() => {
                      // Handle pinned list sections
                      if (sectionId.startsWith('pinned-list-')) {
                        return isSectionEnabled(sectionId);
                      }

                      switch (sectionId) {
                        case 'for-you':
                          // Default to enabled when the backend hasn't registered the
                          // row yet (migration pending); section gates are authoritative once present.
                          return (sectionConfig?.sectionEnabled?.['for-you'] ?? true) && isForYouEnabled;
                        case 'featured-movies':
                          return isSectionEnabled('featured-movies') && isTrendingMoviesEnabled;
                        case 'featured-tv':
                          return isSectionEnabled('featured-tv') && isFeaturedTVShowsEnabled;
                        case 'popular-people':
                          return isSectionEnabled('popular-people');
                        case 'in-theaters':
                          return isSectionEnabled('in-theaters') && isInTheatersEnabled;
                        case 'streaming-movies':
                          return isSectionEnabled('streaming-movies') && isStreamingMoviesEnabled;
                        case 'streaming-tv':
                          return isSectionEnabled('streaming-tv') && isStreamingTVShowsEnabled;
                        case 'curated-lists-promo':
                          return isSectionEnabled('curated-lists-promo') && isCuratedListsPromoEnabled;
                        default:
                          return false;
                      }
                    })();

                    if (!shouldShow) return null;

                    // Handle pinned list sections
                    if (sectionId.startsWith('pinned-list-')) {
                      const listId = parseInt(sectionId.replace('pinned-list-', ''));
                      const listName = getSectionTitle(sectionId);
                      return (
                        <PinnedListSection
                          key={sectionId}
                          ref={(ref) => {
                            if (ref) {
                              pinnedListRefsMap.current.set(listId, ref);
                            } else {
                              pinnedListRefsMap.current.delete(listId);
                            }
                          }}
                          listId={listId}
                          listName={listName}
                        />
                      );
                    }

                    // Render the appropriate component for each section
                    switch (sectionId) {
                      case 'for-you':
                        return <ForYouShelves key={sectionId} />;
                      case 'featured-movies':
                        return <FeaturedMovies key={sectionId} ref={featuredMoviesRef} title={getSectionTitle('featured-movies')} />;
                      case 'featured-tv':
                        return <FeaturedTVShows key={sectionId} ref={featuredTVRef} title={getSectionTitle('featured-tv')} />;
                      case 'popular-people':
                        return <PopularPeopleSection key={sectionId} ref={popularPeopleRef} title={getSectionTitle('popular-people')} />;
                      case 'in-theaters':
                        return <InTheatersMovies key={sectionId} ref={inTheatersRef} title={getSectionTitle('in-theaters')} />;
                      case 'streaming-movies':
                        return <StreamingMovies key={sectionId} ref={streamingMoviesRef} title={getSectionTitle('streaming-movies')} />;
                      case 'streaming-tv':
                        return <StreamingTVShows key={sectionId} ref={streamingTVRef} title={getSectionTitle('streaming-tv')} />;
                      case 'curated-lists-promo':
                        return <CuratedListsPromo key={sectionId} title={getSectionTitle('curated-lists-promo')} />;
                      default:
                        return null;
                    }
                  })
                }

                {/* Empty state when no sections are enabled */}
                {!settingsLoading && !sectionConfigLoading &&
                  !discoverSectionOrder.some(sectionId => {
                    // Handle pinned list sections
                    if (sectionId.startsWith('pinned-list-')) {
                      return isSectionEnabled(sectionId);
                    }

                    switch (sectionId) {
                      case 'for-you':
                        return (sectionConfig?.sectionEnabled?.['for-you'] ?? true) && isForYouEnabled;
                      case 'featured-movies':
                        return isSectionEnabled('featured-movies') && isTrendingMoviesEnabled;
                      case 'featured-tv':
                        return isSectionEnabled('featured-tv') && isFeaturedTVShowsEnabled;
                      case 'popular-people':
                        return isSectionEnabled('popular-people');
                      case 'in-theaters':
                        return isSectionEnabled('in-theaters') && isInTheatersEnabled;
                      case 'streaming-movies':
                        return isSectionEnabled('streaming-movies') && isStreamingMoviesEnabled;
                      case 'streaming-tv':
                        return isSectionEnabled('streaming-tv') && isStreamingTVShowsEnabled;
                      case 'curated-lists-promo':
                        return isSectionEnabled('curated-lists-promo') && isCuratedListsPromoEnabled;
                      default:
                        return false;
                    }
                  }) && (
                  <div className="text-center py-12">
                    <p className="text-gray-400">No discovery sections are currently enabled.</p>
                    <p className="text-gray-500 text-sm mt-1">
                      Check your settings to enable trending and streaming content.
                    </p>
                  </div>
                )}

                {/* Loading state */}
                {(settingsLoading || sectionConfigLoading) && (
                  <div className="space-y-8">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="animate-pulse">
                        <div className="h-8 bg-plex-gray rounded w-48 mb-4"></div>
                        <div className="flex space-x-4 overflow-hidden">
                          {[1, 2, 3, 4, 5].map((j) => (
                            <div key={j} className="flex-shrink-0 w-36 sm:w-44">
                              <div className="aspect-[2/3] bg-plex-gray rounded-lg"></div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </StickyHeaderProvider>
  );
};

export default DiscoverPage;
