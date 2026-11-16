import React, { useMemo } from 'react';
import { FeaturedMovies } from '../../movies/components/FeaturedMovies';
import { FeaturedTVShows } from '../../tv-shows/components/FeaturedTVShows';
import { InTheatersMovies } from '../../movies/components/InTheatersMovies';
import StreamingMovies from '../../movies/components/StreamingMovies';
import StreamingTVShows from '../../tv-shows/components/StreamingTVShows';
import { CuratedListsPromo } from '../../search/components/CuratedListsPromo';
import { PinnedListSection } from '../components/PinnedListSection';
import { PopularPeopleSection } from '../components/PopularPeopleSection';
import { DISCOVER_SHELVES, shelvesForPage } from '../../../shared/config/shelfPages';
import { PageSearchResults } from '../../search/unified/PageSearch';
import { useDesktopSearch } from '../../search/unified/DesktopSearchContext';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { useSectionConfig } from '../../settings/hooks/useSectionConfig';
import { useStuckShelfHeaders } from '../../../shared/hooks/useStuckShelfHeaders';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { EmptyState } from '../../../shared/components/ui/EmptyState';
import { useAuth } from '../../authentication/AuthContext';
import { sectionPath } from '../../settings/config/categories';
import { ShelfPageSkeleton } from '../../../shared/components/ui/ShelfSkeleton';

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

export const DiscoverPage: React.FC = () => {
  useStuckShelfHeaders();
  const { user } = useAuth();
  const {
    isTrendingMoviesEnabled,
    isFeaturedTVShowsEnabled,
    isInTheatersEnabled,
    isStreamingMoviesEnabled,
    isStreamingTVShowsEnabled,
    isCuratedListsPromoEnabled,
    loading: settingsLoading
  } = useSettings();

  const {
    sectionConfig,
    loading: sectionConfigLoading,
    isSectionEnabled,
    getSectionTitle
  } = useSectionConfig();

  // Search state
  const { isDesktop } = useViewportDetection();
  // The header's search field; results replace this page's content (desktop).
  const search = useDesktopSearch();
  const hasSearchResults = isDesktop && search.isActive;

  // Discover is the catalog; personal shelves (For You, Plex, requests) live on Home.
  const discoverSectionOrder = useMemo(
    () => sectionConfig?.sectionOrder ? shelvesForPage(sectionConfig.sectionOrder, 'discover') : [...DISCOVER_SHELVES],
    [sectionConfig?.sectionOrder]
  );

  return (
      <div className="min-h-screen pb-32 sm:pb-24">
        {/* Top spacer for fixed header */}
        <div className="w-full" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }} />

        <div className="relative">
          {/* Content Section */}
          <div className={`w-full pl-4 sm:pl-6 lg:pl-8 ${hasSearchResults ? 'pr-4 sm:pr-6 lg:pr-8' : ''} lg:pt-6 min-h-screen`}>
            {/* Search Results */}
            {hasSearchResults && (
              <div className="relative z-0">
                <PageSearchResults search={search} />
              </div>
            )}

            {/* Only show discovery sections if no search results */}
            {!hasSearchResults && (
              <div className="shelf-stack">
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
                          listId={listId}
                          listName={listName}
                        />
                      );
                    }

                    // Render the appropriate component for each section
                    switch (sectionId) {
                      case 'featured-movies':
                        return <FeaturedMovies key={sectionId} title={getSectionTitle('featured-movies')} />;
                      case 'featured-tv':
                        return <FeaturedTVShows key={sectionId} title={getSectionTitle('featured-tv')} />;
                      case 'popular-people':
                        return <PopularPeopleSection key={sectionId} title={getSectionTitle('popular-people')} />;
                      case 'in-theaters':
                        return <InTheatersMovies key={sectionId} title={getSectionTitle('in-theaters')} />;
                      case 'streaming-movies':
                        return <StreamingMovies key={sectionId} title={getSectionTitle('streaming-movies')} />;
                      case 'streaming-tv':
                        return <StreamingTVShows key={sectionId} title={getSectionTitle('streaming-tv')} />;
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
                  user?.isAdmin ? (
                    <EmptyState
                      className="py-12"
                      message="No Discover shelves are turned on."
                      action={{ label: 'Choose shelves', to: sectionPath('discover', 'shelves') }}
                    />
                  ) : (
                    <EmptyState className="py-12" message="Nothing to discover yet. Check back soon." />
                  )
                )}

                {/* Loading state */}
                {(settingsLoading || sectionConfigLoading) && <ShelfPageSkeleton />}
              </div>
            )}
          </div>
        </div>
      </div>
  );
};

export default DiscoverPage;
