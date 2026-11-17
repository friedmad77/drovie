import React from 'react';
import { UserRequests } from '../../admin/components/UserRequests';
import { HealthStatusCard } from '../components/HealthStatusCard';
import { UpdateAvailableCard } from '../components/UpdateAvailableCard';
import { SetupChecklistCard } from '../components/SetupChecklistCard';
import { FirstSyncCard } from '../components/FirstSyncCard';
import { QueueSummaryCard } from '../components/QueueSummaryCard';
import { RecentlyAddedMovies } from '../../movies/components/RecentlyAddedMovies';
import { RecentlyAddedTVShows } from '../../tv-shows/components/RecentlyAddedTVShows';
import { ContinueWatching } from '../../movies/components/ContinueWatching';
import { RequestStats } from '../../admin/components/RequestStats';
import { ForYouShelves } from '../../personalization/components/ForYouShelves';
import { shelvesForPage } from '../../../shared/config/shelfPages';
import { PageSearchResults } from '../../search/unified/PageSearch';
import { useDesktopSearch } from '../../search/unified/DesktopSearchContext';
import { useSettings } from '../../../shared/contexts/SettingsContext';
import { useSectionConfig } from '../../settings/hooks/useSectionConfig';
import { useStuckShelfHeaders } from '../../../shared/hooks/useStuckShelfHeaders';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { ShelfPageSkeleton } from '../../../shared/components/ui/ShelfSkeleton';

export const RequestPage: React.FC = () => {
  useStuckShelfHeaders();
  const { isDesktop } = useViewportDetection();
  // The header's search field; results replace this page's content (desktop).
  const search = useDesktopSearch();
  const hasSearchResults = isDesktop && search.isActive;
  const { isRecentlyAddedTVShowsEnabled, isRecentlyAddedEnabled, isContinueWatchingEnabled, isRequestStatsEnabled, isForYouEnabled, loading: settingsLoading } = useSettings();
  const { sectionConfig, loading: sectionConfigLoading, getSectionOrder, isSectionEnabled, getSectionTitle } = useSectionConfig();

  return (
      <div className="min-h-screen pb-32 sm:pb-24">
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
              <div className="shelf-stack">
                {/* Admin work (approvals, sources, downloads) lives on Requests › Queue; Home just points there. */}
                <SetupChecklistCard />
                <FirstSyncCard />
                <HealthStatusCard />
                <UpdateAvailableCard />
                <QueueSummaryCard />
                {(settingsLoading || sectionConfigLoading) && <ShelfPageSkeleton />}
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
                        return <ContinueWatching key={sectionId} title={getSectionTitle('continue-watching')} />;
                      case 'recently-added-tv':
                        return <RecentlyAddedTVShows key={sectionId} title={getSectionTitle('recently-added-tv')} />;
                      case 'recently-added-movies':
                        return <RecentlyAddedMovies key={sectionId} title={getSectionTitle('recently-added-movies')} />;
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
  );
};

