import React, { useState, useRef, useCallback } from 'react';
import { UserRequests } from '../../admin/components/UserRequests';
import { QueueSummaryCard } from '../components/QueueSummaryCard';
import { RecentlyAddedMovies, RecentlyAddedMoviesRef } from '../../movies/components/RecentlyAddedMovies';
import { RecentlyAddedTVShows, RecentlyAddedTVShowsRef } from '../../tv-shows/components/RecentlyAddedTVShows';
import { ContinueWatching, ContinueWatchingRef } from '../../movies/components/ContinueWatching';
import { RequestStats } from '../../admin/components/RequestStats';
import { ForYouShelves } from '../../personalization/components/ForYouShelves';
import { shelvesForPage } from '../../../shared/config/shelfPages';
import { PageSearchResults } from '../../search/unified/PageSearch';
import { useDesktopSearch } from '../../search/unified/DesktopSearchContext';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { useSectionConfig } from '../../settings/hooks/useSectionConfig';
import { StickyHeaderProvider, useStickyHeaderContext } from '../../../shared/contexts/StickyHeaderContext';
import { StickyHeader } from '../../../shared/components/ui/StickyHeader';
import { useUserRequests } from '../../user/hooks/useUserRequests';
import { useEpisodeRequests } from '../../tv-shows/hooks/useEpisodeRequests';
import { useTVShowRequests } from '../../tv-shows/contexts/UnifiedTVShowContext';
import { useAuth } from '../../authentication/AuthContext';
import { List, Search, PersonRaisedHand, MotionPlay } from '../../../shared/components/ui/icons';
import { ArrowTrendingUpIcon as TrendingUp, PlayCircleIcon as PlayCircle, ChartBarIcon as BarChart3 } from '@heroicons/react/24/outline';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

interface CentralizedStickyHeadersProps {
  searchResultCount: number | null;
  onRefreshRecentlyAddedMovies: () => Promise<void>;
  onRefreshRecentlyAddedTV: () => Promise<void>;
  onRefreshContinueWatching: () => Promise<void>;
  isRefreshingRecentlyAddedMovies: boolean;
  isRefreshingRecentlyAddedTV: boolean;
  isRefreshingContinueWatching: boolean;
}

const CentralizedStickyHeaders: React.FC<CentralizedStickyHeadersProps> = ({
  searchResultCount,
  onRefreshRecentlyAddedMovies,
  onRefreshRecentlyAddedTV,
  onRefreshContinueWatching,
  isRefreshingRecentlyAddedMovies,
  isRefreshingRecentlyAddedTV,
  isRefreshingContinueWatching
}) => {
  const { activeSection } = useStickyHeaderContext();
  const { activeRequests, refetch: refetchUserRequests } = useUserRequests();
  const { getSectionTitle } = useSectionConfig();
  const { episodeRequests, refetch: refetchEpisodeRequests } = useEpisodeRequests();
  const { fetchTVShowRequests } = useTVShowRequests();
  const { user } = useAuth();
  const [isRefreshingUser, setIsRefreshingUser] = useState(false);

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

  return (
    <>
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
        countText={searchResultCount !== null ? `${searchResultCount.toLocaleString()} results` : undefined}
        isSticky={activeSection === 'search-results'}
        shouldShow={activeSection === 'search-results'}
        headerRef={{ current: null }}
        sectionId="search-results"
      />
    </>
  );
};

export const RequestPage: React.FC = () => {
  const { isDesktop } = useViewportDetection();
  // The header's search field; results replace this page's content (desktop).
  const search = useDesktopSearch();
  const hasSearchResults = isDesktop && search.isActive;
  const searchResultCount = hasSearchResults && search.phase.kind === 'results' ? search.filteredItems.length : null;
  const { isRecentlyAddedTVShowsEnabled, isRecentlyAddedEnabled, isContinueWatchingEnabled, isRequestStatsEnabled, isForYouEnabled, loading: settingsLoading } = useSettings();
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


  return (
    <StickyHeaderProvider>
      <div className="min-h-screen pb-32 sm:pb-24">
        {/* Centralized Sticky Headers */}
        <CentralizedStickyHeaders
          searchResultCount={searchResultCount}
          onRefreshRecentlyAddedMovies={handleRefreshRecentlyAddedMovies}
          onRefreshRecentlyAddedTV={handleRefreshRecentlyAddedTV}
          onRefreshContinueWatching={handleRefreshContinueWatching}
          isRefreshingRecentlyAddedMovies={isRefreshingRecentlyAddedMovies}
          isRefreshingRecentlyAddedTV={isRefreshingRecentlyAddedTV}
          isRefreshingContinueWatching={isRefreshingContinueWatching}
        />
        
        {/* Top spacer for fixed header */}
        <div className="w-full" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }} />

        <div className="relative">
          {/* Content Section */}
          <div className={`w-full pl-4 sm:pl-6 lg:pl-8 ${hasSearchResults ? 'pr-4 sm:pr-6 lg:pr-8' : ''} lg:pt-6 min-h-screen`}>
            {/* Search Results - rendered outside fixed container */}
            {hasSearchResults && (
              <div className="relative z-0">
                <PageSearchResults search={search} />
              </div>
            )}
            
            {/* Only show sections if no search results */}
            {!hasSearchResults && (
              <div className="space-y-8">
                {/* Admin work (approvals, sources, downloads) lives on Requests › Queue; Home just points there. */}
                <QueueSummaryCard />
                {/* Render sections in the configured order */}
                {!settingsLoading && !sectionConfigLoading && sectionConfig &&
                  shelvesForPage(getSectionOrder(), 'home').map((sectionId) => {
                    // Check if the section should be shown
                    // Catalog shelves live on Discover; see shared/config/shelfPages.ts.
                    const shouldShow = (() => {
                      switch (sectionId) {
                        case 'user-requests':
                          return true; // User requests always shown
                        case 'continue-watching':
                          return isSectionEnabled('continue-watching') && isContinueWatchingEnabled;
                        case 'for-you':
                          // Default to enabled until the backend registers the row; the gate is authoritative once present.
                          return (sectionConfig?.sectionEnabled?.['for-you'] ?? true) && isForYouEnabled;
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
                      case 'user-requests':
                        return <UserRequests key={sectionId} title={getSectionTitle('user-requests')} />;
                      case 'for-you':
                        return <ForYouShelves key={sectionId} />;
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

