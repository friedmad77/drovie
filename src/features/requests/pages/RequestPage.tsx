import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MovieSearch } from '../../movies/components/MovieSearch';
import { PendingApprovals } from '../../admin/components/PendingApprovals';
import { ReadyForDownload } from '../../admin/components/ReadyForDownload';
import { UserRequests } from '../../admin/components/UserRequests';
import { RecentlyAddedMovies, RecentlyAddedMoviesRef } from '../../movies/components/RecentlyAddedMovies';
import { RecentlyAddedTVShows, RecentlyAddedTVShowsRef } from '../../tv-shows/components/RecentlyAddedTVShows';
import { ContinueWatching, ContinueWatchingRef } from '../../movies/components/ContinueWatching';
import { RequestStats } from '../../admin/components/RequestStats';
import { SearchResultsRenderer, SearchResultsData } from '../../search/components/SearchResultsRenderer';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { useSectionConfig } from '../../settings/hooks/useSectionConfig';
import { StickyHeaderProvider, useStickyHeaderContext } from '../../../shared/contexts/StickyHeaderContext';
import { StickyHeader } from '../../../shared/components/ui/StickyHeader';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useSearch } from '../../../shared/contexts/SearchContext';
import { useHeaderSearch } from '../../../shared/contexts/HeaderSearchContext';
import { useUserRequests } from '../../user/hooks/useUserRequests';
import { useEpisodeRequests } from '../../tv-shows/hooks/useEpisodeRequests';
import { useTVShowRequests } from '../../tv-shows/contexts/UnifiedTVShowContext';
import { useAuth } from '../../authentication/AuthContext';
import { useHeaderHeightDetailed } from '../../../shared/hooks/useHeaderHeight';
import { List, Search, Download, Hourglass, PersonRaisedHand, MotionPlay } from '../../../shared/components/ui/icons';
import { ArrowTrendingUpIcon as TrendingUp, PlayCircleIcon as PlayCircle, ChartBarIcon as BarChart3 } from '@heroicons/react/24/outline';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { CompactHeaderSearch } from '../../search/components/CompactHeaderSearch';
import type { ExposedSearchState } from '../../search/components/MovieSearchContainer';

interface CentralizedStickyHeadersProps {
  searchResults?: SearchResultsData | null;
  hasSearchResults: boolean;
  onRefreshRecentlyAddedMovies: () => Promise<void>;
  onRefreshRecentlyAddedTV: () => Promise<void>;
  onRefreshContinueWatching: () => Promise<void>;
  isRefreshingRecentlyAddedMovies: boolean;
  isRefreshingRecentlyAddedTV: boolean;
  isRefreshingContinueWatching: boolean;
}

const CentralizedStickyHeaders: React.FC<CentralizedStickyHeadersProps> = ({
  searchResults,
  hasSearchResults,
  onRefreshRecentlyAddedMovies,
  onRefreshRecentlyAddedTV,
  onRefreshContinueWatching,
  isRefreshingRecentlyAddedMovies,
  isRefreshingRecentlyAddedTV,
  isRefreshingContinueWatching
}) => {
  const { activeSection } = useStickyHeaderContext();
  const { requests, fetchRequests } = useRequests();
  const { activeRequests, refetch: refetchUserRequests } = useUserRequests();
  const { getSectionTitle } = useSectionConfig();
  const { episodeRequests, refetch: refetchEpisodeRequests } = useEpisodeRequests();
  const { fetchTVShowRequests, refreshTVShowRequests } = useTVShowRequests();
  const { user } = useAuth();
  const [isRefreshingUser, setIsRefreshingUser] = useState(false);
  const [isRefreshingPending, setIsRefreshingPending] = useState(false);

  // Calculate pending approvals count - movies without torrents + TV episodes without torrents
  const pendingMovieCount = requests.filter(req =>
    req.status === 'wanted' && (req.torrentAvailability == null || (req.torrentAvailability.count || 0) === 0)
  ).length;

  const pendingEpisodeRequests = episodeRequests.filter(req =>
    req.status === 'wanted' && (req.torrent_count == null || req.torrent_count === 0)
  );

  // Group pending episodes by TV show for consolidated count
  const pendingEpisodeGroups = pendingEpisodeRequests.reduce((groups, episode) => {
    const tvShowId = episode.tvshow.id;
    if (!groups[tvShowId]) {
      groups[tvShowId] = [];
    }
    groups[tvShowId].push(episode);
    return groups;
  }, {} as Record<number, typeof pendingEpisodeRequests>);

  // Count all individual episodes (not consolidated groups)
  let pendingTVCount = 0;
  Object.values(pendingEpisodeGroups).forEach(episodes => {
    pendingTVCount += episodes.length; // Count all episodes individually
  });

  const pendingRequestCount = pendingMovieCount + pendingTVCount;

  // Calculate ready for download count - movies with torrents + TV episodes with torrents
  const readyMovieCount = requests.filter(req =>
    (req.status === 'wanted' && req.torrentAvailability != null && (req.torrentAvailability.count || 0) > 0) ||
    req.status === 'acquiring'
  ).length;

  const readyEpisodeRequests = episodeRequests.filter(req =>
    (req.status === 'wanted' && req.torrent_count != null && req.torrent_count > 0) ||
    req.status === 'acquiring'
  );

  // Count all ready TV episodes individually
  const readyTVCount = readyEpisodeRequests.length;

  const readyForDownloadCount = readyMovieCount + readyTVCount;

  // Calculate user requests count - need to include TV episodes for current user
  const userMovieRequests = activeRequests.length;

  // Get user's TV episode requests (excluding archived and rejected)
  const userEpisodeRequests = episodeRequests.filter(req =>
    req.requestedBy === user?.username &&
    req.status !== 'rejected' &&
    !req.archivedAt
  );

  // Count all user's TV episodes individually
  const userTVCount = userEpisodeRequests.length;

  const userTotalCount = userMovieRequests + userTVCount;

  // Refresh handlers for sticky headers
  const handleRefreshUserRequests = useCallback(async () => {
    setIsRefreshingUser(true);
    try {
      // Create a minimum duration promise for the animation
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));

      // Refresh all user request types in parallel
      const refreshPromise = Promise.all([
        refetchUserRequests(),
        refetchEpisodeRequests(),
        fetchTVShowRequests()
      ]);

      // Wait for both the refresh and minimum duration
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh user requests:', error);
    } finally {
      setIsRefreshingUser(false);
    }
  }, [refetchUserRequests, refetchEpisodeRequests, fetchTVShowRequests]);

  const handleRefreshPendingApprovals = useCallback(async () => {
    setIsRefreshingPending(true);
    try {
      // Create a minimum duration promise for the animation
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));

      // Refresh both movie and TV show requests
      const refreshPromise = Promise.all([
        fetchRequests(),
        refreshTVShowRequests ? refreshTVShowRequests() : Promise.resolve()
      ]);

      // Wait for both the refresh and minimum duration
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh pending approvals:', error);
    } finally {
      setIsRefreshingPending(false);
    }
  }, [fetchRequests, refreshTVShowRequests]);

  return (
    <>
      <StickyHeader
        icon={Hourglass}
        title={getSectionTitle('pending-approvals')}
        count={pendingRequestCount}
        isSticky={activeSection === 'pending-approvals'}
        shouldShow={activeSection === 'pending-approvals'}
        headerRef={{ current: null }}
        onRefresh={user?.isAdmin ? handleRefreshPendingApprovals : undefined}
        isRefreshing={isRefreshingPending}
        sectionId="pending-approvals"
      />
      <StickyHeader
        icon={Download}
        title={getSectionTitle('ready-for-download')}
        count={readyForDownloadCount}
        isSticky={activeSection === 'ready-for-download'}
        shouldShow={activeSection === 'ready-for-download'}
        headerRef={{ current: null }}
        colorTheme="green"
        sectionId="ready-for-download"
      />
      <StickyHeader
        icon={PersonRaisedHand}
        title={getSectionTitle('user-requests')}
        count={userTotalCount}
        isSticky={activeSection === 'user-requests'}
        shouldShow={activeSection === 'user-requests'}
        headerRef={{ current: null }}
        onRefresh={handleRefreshUserRequests}
        isRefreshing={isRefreshingUser}
        sectionId="user-requests"
      />
      <StickyHeader
        icon={MotionPlay}
        title={getSectionTitle('continue-watching')}
        isSticky={activeSection === 'continue-watching'}
        shouldShow={activeSection === 'continue-watching'}
        headerRef={{ current: null }}
        onRefresh={onRefreshContinueWatching}
        isRefreshing={isRefreshingContinueWatching}
        sectionId="continue-watching"
      />
      <StickyHeader
        icon={TrendingUp}
        title="My Most Requested Movies"
        isSticky={activeSection === 'popular-requests'}
        shouldShow={activeSection === 'popular-requests'}
        headerRef={{ current: null }}
        sectionId="popular-requests"
      />
      <StickyHeader
        icon={PlayCircle}
        title={getSectionTitle('recently-added-tv')}
        isSticky={activeSection === 'recently-added-tv'}
        shouldShow={activeSection === 'recently-added-tv'}
        headerRef={{ current: null }}
        onRefresh={onRefreshRecentlyAddedTV}
        isRefreshing={isRefreshingRecentlyAddedTV}
        sectionId="recently-added-tv"
      />
      <StickyHeader
        icon={PlayCircle}
        title={getSectionTitle('recently-added-movies')}
        isSticky={activeSection === 'recently-added-movies'}
        shouldShow={activeSection === 'recently-added-movies'}
        headerRef={{ current: null }}
        onRefresh={onRefreshRecentlyAddedMovies}
        isRefreshing={isRefreshingRecentlyAddedMovies}
        sectionId="recently-added-movies"
      />
      <StickyHeader
        icon={BarChart3}
        title={getSectionTitle('request-stats')}
        isSticky={activeSection === 'request-stats'}
        shouldShow={activeSection === 'request-stats'}
        headerRef={{ current: null }}
        sectionId="request-stats"
      />
      <StickyHeader
        icon={List}
        title={getSectionTitle('curated-lists-promo')}
        isSticky={activeSection === 'curated-lists-promo'}
        shouldShow={activeSection === 'curated-lists-promo'}
        headerRef={{ current: null }}
        sectionId="curated-lists-promo"
      />
      <StickyHeader
        icon={Search}
        title="Search Results"
        countText={hasSearchResults && searchResults ? `${(searchResults.movies.length + searchResults.tvShows.length).toLocaleString()} results` : hasSearchResults ? "0 results" : undefined}
        isSticky={activeSection === 'search-results'}
        shouldShow={activeSection === 'search-results'}
        headerRef={{ current: null }}
        sectionId="search-results"
      />
    </>
  );
};

export const RequestPage: React.FC = () => {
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
  const { isRecentlyAddedTVShowsEnabled, isRecentlyAddedEnabled, isContinueWatchingEnabled, isRequestStatsEnabled, loading: settingsLoading } = useSettings();
  const { sectionConfig, loading: sectionConfigLoading, getSectionOrder, isSectionEnabled, getSectionTitle } = useSectionConfig();

  // Refs for component refresh methods
  const recentlyAddedMoviesRef = useRef<RecentlyAddedMoviesRef>(null);
  const recentlyAddedTVRef = useRef<RecentlyAddedTVShowsRef>(null);
  const continueWatchingRef = useRef<ContinueWatchingRef>(null);

  // Refresh state
  const [isRefreshingRecentlyAddedMovies, setIsRefreshingRecentlyAddedMovies] = useState(false);
  const [isRefreshingRecentlyAddedTV, setIsRefreshingRecentlyAddedTV] = useState(false);
  const [isRefreshingContinueWatching, setIsRefreshingContinueWatching] = useState(false);

  const handleRefreshRecentlyAddedMovies = useCallback(async () => {
    setIsRefreshingRecentlyAddedMovies(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = recentlyAddedMoviesRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh recently added movies:', error);
    } finally {
      setIsRefreshingRecentlyAddedMovies(false);
    }
  }, []);

  const handleRefreshRecentlyAddedTV = useCallback(async () => {
    setIsRefreshingRecentlyAddedTV(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = recentlyAddedTVRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh recently added TV:', error);
    } finally {
      setIsRefreshingRecentlyAddedTV(false);
    }
  }, []);

  const handleRefreshContinueWatching = useCallback(async () => {
    setIsRefreshingContinueWatching(true);
    try {
      const minimumDuration = new Promise(resolve => setTimeout(resolve, 750));
      const refreshPromise = continueWatchingRef.current?.refresh() || Promise.resolve();
      await Promise.all([refreshPromise, minimumDuration]);
    } catch (error) {
      console.error('Failed to refresh continue watching:', error);
    } finally {
      setIsRefreshingContinueWatching(false);
    }
  }, []);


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
      const shouldBeSticky = rect.top <= baseHeaderHeight;
      setIsSearchSticky(shouldBeSticky);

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
        <CompactHeaderSearch state={exposedSearchState} />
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

  return (
    <StickyHeaderProvider>
      <div className="min-h-screen pb-32 sm:pb-24">
        {/* Centralized Sticky Headers */}
        <CentralizedStickyHeaders
          searchResults={searchResults}
          hasSearchResults={hasSearchResults}
          onRefreshRecentlyAddedMovies={handleRefreshRecentlyAddedMovies}
          onRefreshRecentlyAddedTV={handleRefreshRecentlyAddedTV}
          onRefreshContinueWatching={handleRefreshContinueWatching}
          isRefreshingRecentlyAddedMovies={isRefreshingRecentlyAddedMovies}
          isRefreshingRecentlyAddedTV={isRefreshingRecentlyAddedTV}
          isRefreshingContinueWatching={isRefreshingContinueWatching}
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
            {/* Search Results - rendered outside fixed container */}
            {hasSearchResults && searchResults && (
              <div className="relative z-0">
                <SearchResultsRenderer searchResults={searchResults} />
              </div>
            )}
            
            {/* Only show sections if no search results */}
            {!hasSearchResults && (
              <div className="space-y-8">
                {/* Render sections in the configured order */}
                {!settingsLoading && !sectionConfigLoading && sectionConfig &&
                  getSectionOrder().map((sectionId) => {
                    // Check if the section should be shown
                    // Note: Discovery sections (featured-movies, featured-tv, in-theaters, streaming-movies, streaming-tv, for-you)
                    // live on the Discover page, not the homepage
                    const shouldShow = (() => {
                      switch (sectionId) {
                        case 'pending-approvals':
                          return true; // Admin sections always shown
                        case 'ready-for-download':
                          return true; // Admin sections always shown
                        case 'user-requests':
                          return true; // User requests always shown
                        case 'continue-watching':
                          return isSectionEnabled('continue-watching') && isContinueWatchingEnabled;
                        case 'recently-added-tv':
                          return isSectionEnabled('recently-added-tv') && isRecentlyAddedTVShowsEnabled;
                        case 'recently-added-movies':
                          return isSectionEnabled('recently-added-movies') && isRecentlyAddedEnabled;
                        case 'request-stats':
                          return isSectionEnabled('request-stats') && isRequestStatsEnabled;
                        default:
                          return false;
                      }
                    })();

                    if (!shouldShow) return null;

                    // Render the appropriate component for each section
                    switch (sectionId) {
                      case 'pending-approvals':
                        return <PendingApprovals key={sectionId} title={getSectionTitle('pending-approvals')} />;
                      case 'ready-for-download':
                        return <ReadyForDownload key={sectionId} title={getSectionTitle('ready-for-download')} />;
                      case 'user-requests':
                        return <UserRequests key={sectionId} title={getSectionTitle('user-requests')} />;
                      case 'continue-watching':
                        return <ContinueWatching key={sectionId} ref={continueWatchingRef} title={getSectionTitle('continue-watching')} />;
                      case 'recently-added-tv':
                        return <RecentlyAddedTVShows key={sectionId} ref={recentlyAddedTVRef} title={getSectionTitle('recently-added-tv')} />;
                      case 'recently-added-movies':
                        return <RecentlyAddedMovies key={sectionId} ref={recentlyAddedMoviesRef} title={getSectionTitle('recently-added-movies')} />;
                      case 'request-stats':
                        return <RequestStats key={sectionId} title={getSectionTitle('request-stats')} />;
                      default:
                        return null;
                    }
                  })
                }
              </div>
            )}
          </div>
        </div>
      </div>
    </StickyHeaderProvider>
  );
};

