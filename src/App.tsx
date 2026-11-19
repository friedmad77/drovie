import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './features/authentication/AuthContext';
import { RequestProvider } from './shared/contexts/RequestContext';
import { UnifiedTVShowProvider } from './features/tv-shows/contexts/UnifiedTVShowContext';
import { SearchProvider } from './shared/contexts/SearchContext';
import { DesktopSearchProvider } from './features/search/unified/DesktopSearchContext';
import { MovieCacheProvider } from './shared/contexts/MovieCacheContext';
import { BreadcrumbProvider } from './shared/contexts/BreadcrumbContext';
import { DetailsDrawerProvider } from './shared/contexts/DetailsDrawerContext';
import { SettingsProvider } from './shared/contexts/SettingsContext';
import { ServerEventsProvider } from './shared/contexts/ServerEventsContext';
import { UIProvider, useUI } from './shared/contexts/UIContext';
import { SideNavigationProvider } from './shared/contexts/SideNavigationContext';
import { FollowsProvider } from './shared/contexts/FollowsContext';
import { DownloadingMoviesProvider } from './features/movies/contexts/DownloadingMoviesContext';
import { DownloadingEpisodesProvider } from './features/tv-shows/contexts/DownloadingEpisodesContext';
import { useEffect } from 'react';
import pushNotificationService from './features/user/services/pushNotificationService';
import { apiClient } from './shared/utils/apiClient';
import { Header } from './shared/components/layout/Header';
import { IOSAppPromoBanner } from './shared/components/layout/IOSAppPromoBanner';
import { Login } from './features/authentication/components/Login';
import { ScrollToTop } from './shared/components/ScrollToTop';
import { RequestProcessingModal } from './shared/components/modals/RequestProcessingModal';
import { VersionUpdateModal } from './shared/components/modals/VersionUpdateModal';
import { NewlyAvailableModal } from './shared/components/modals/NewlyAvailableModal';
import { Toast } from './shared/components/ui/Toast';
import { useVersionCheck } from './shared/hooks/useVersionCheck';
import { useNewlyAvailable } from './shared/hooks/useNewlyAvailable';
import { RequestPage } from './features/requests/pages/RequestPage';
import { MovieDetailsPage } from './features/movies/pages/MovieDetailsPage';
import { TVShowDetailsPage } from './features/tv-shows/pages/TVShowDetailsPage';
import { SeasonDetailsPage } from './features/tv-shows/pages/SeasonDetailsPage';
import { EpisodeDetailsPage } from './features/tv-shows/pages/EpisodeDetailsPage';
import { PersonDetailsPage } from './features/person/pages/PersonDetailsPage';
import { BrowseListsPage } from './features/search/pages/BrowseListsPage';
import { ListDetailPage } from './features/search/pages/ListDetailPage';
import { DiscoverPage } from './features/discover/pages/DiscoverPage';
import { BottomNavigation } from './shared/components/layout/BottomNavigation';
import { SideNavigation } from './shared/components/layout/SideNavigation';
import { BootSkeleton } from './shared/components/layout/BootSkeleton';
import { bootSkeletonVariant } from './shared/utils/bootSkeleton';
import { SearchDrawer } from './shared/components/drawers/SearchDrawer';
import { RequestHistoryDrawer } from './shared/components/drawers/RequestHistoryDrawer';
import { WatchlistDrawer } from './shared/components/drawers/WatchlistDrawer';
import { CollectionsDrawer } from './shared/components/drawers/CollectionsDrawer';
import { WatchlistProvider } from './shared/contexts/WatchlistContext';
import WatchlistPage from './features/watchlist/pages/WatchlistPage';
import { DetailsDrawer } from './shared/components/drawers/DetailsDrawer';
import { useSidebarLayout } from './shared/hooks/useSidebarLayout';
import { SimpleUserAdminPage } from './features/admin/pages/SimpleUserAdminPage';
import { NASStoragePage } from './features/admin/pages/NASStoragePage';
import { PlexMediaDetailsPage } from './features/admin/pages/PlexMediaDetailsPage';
import { NASStorageMobileDrawer } from './features/admin/components/NASStorageMobileDrawer';
import { BulkTorrentSearch } from './features/admin/components/BulkTorrentSearch';
import { SettingsPage } from './features/settings/pages/SettingsPage';
import { UserSettingsPage } from './features/user/pages/UserSettingsPage';
import { RequestsPage } from './features/requests/pages/RequestsPage';
import { YourTastePage } from './features/personalization/pages/YourTastePage';
import { AdminUserTasteProfilePage } from './features/admin/pages/AdminUserTasteProfilePage';
import { ErrorBoundary } from './shared/components/ErrorBoundary';
import { AuthGuard } from './features/authentication/components/AuthGuard';
import { PerformanceMonitor } from './shared/components/PerformanceMonitor';
import { appUrl, ROUTER_BASENAME } from './shared/utils/basePath';
import { SetupWizard } from './features/setup/components/SetupWizard';
import { useSetupStatus } from './features/setup/hooks/useSetupStatus';
import { LegalPage } from './features/legal/pages/LegalPage';
import { isLegalPath } from './features/legal/legalPaths';

/** Whether a login was saved on this device; the check that it is still good comes after. */
const hasStoredLogin = (): boolean => {
  try {
    return !!(localStorage.getItem('authToken') || localStorage.getItem('refreshToken'));
  } catch {
    return false;
  }
};

const AppContent = () => {
  const { user, isAuthenticated, login, plexOAuthLogin, completeAutoLogin, autoLoginUser, loading, error, logout } = useAuth();
  const { status: setupStatus, refresh: refreshSetupStatus } = useSetupStatus();
  const { state, modals } = useUI();
  const { marginStyle, isDesktop } = useSidebarLayout();
  const { pathname } = useLocation();
  
  const { hasNewVersion, reloadApp } = useVersionCheck({
    checkInterval: 60000, // Check every minute
    enabled: isAuthenticated, // Only check when user is logged in
  });

  const { dismiss: dismissNewlyAvailable } = useNewlyAvailable();

  // Initialize push notification service only after authentication is resolved
  useEffect(() => {
    // Only initialize push notifications if user is authenticated or auth check is complete
    if (!loading) {
      pushNotificationService.initialize().catch(console.error);
    }
  }, [loading]);

  // Expose debug functions to browser console
  useEffect(() => {
    // Expose debug functions to browser console (development only)
    if (import.meta.env.DEV) {
      (window as Window & typeof globalThis & {
        clearAPICache?: () => void;
        getAPICacheSize?: () => number;
        inspectAPICache?: () => Map<string, unknown>;
      }).clearAPICache = () => {
        apiClient.clearLocalCache();
        console.log('🧹 API client cache cleared');
      };
      (window as Window & typeof globalThis & {
        clearAPICache?: () => void;
        getAPICacheSize?: () => number;
        inspectAPICache?: () => Map<string, unknown>;
      }).getAPICacheSize = () => {
        const size = (apiClient as unknown as { cache: { size: number } }).cache.size;
        console.log(`📊 API client cache size: ${size}`);
        return size;
      };
      (window as Window & typeof globalThis & {
        clearAPICache?: () => void;
        getAPICacheSize?: () => number;
        inspectAPICache?: () => Map<string, unknown>;
      }).inspectAPICache = () => {
        const cache = (apiClient as unknown as { cache: Map<string, unknown> }).cache;
        console.log('🔍 API client cache contents:', Array.from(cache.keys()));
        return cache;
      };
    }
  }, [loading]);

  // Terms, privacy and credits are public and render without the app shell, signed in
  // or not, so the App Store listing and the login page can link to them (PLX-246).
  if (isLegalPath(pathname)) {
    return <LegalPage />;
  }

  // Show loading spinner during initial authentication check
  if (loading && !isAuthenticated) {
    // A desktop detail page opened by refresh or link, with a saved login, gets its
    // skeleton instead (PLX-316): the login check and the page's own fetch run one
    // after the other, so the skeleton would otherwise barely show.
    const bootVariant = isDesktop && hasStoredLogin() ? bootSkeletonVariant(pathname) : null;
    if (bootVariant) return <BootSkeleton variant={bootVariant} />;
    return (
      <div className="min-h-screen bg-plex-black flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-plex-orange mx-auto mb-4"></div>
          <p className="text-white">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
        <IOSAppPromoBanner />
        <Login
          setupMessage={setupStatus && !setupStatus.claimed
            ? setupStatus.setupCodeRequired
              ? 'This server is new and has no owner yet. Enter the setup code from the server log, then sign in with the Plex account that owns your Plex Media Server.'
              : 'This server is new and has no owner yet. Sign in with the Plex account that owns your Plex Media Server to set it up.'
            : undefined}
          setupCodeRequired={!!setupStatus?.setupCodeRequired}
          onLogin={login}
          onPlexOAuthLogin={plexOAuthLogin}
          onCompleteAutoLogin={completeAutoLogin}
          autoLoginUser={autoLoginUser}
          loading={loading}
          error={error || undefined}
        />
      </>
    );
  }

  // First run: the owner finishes setup before anything else renders.
  if (setupStatus && !setupStatus.completed && user?.isAdmin) {
    return (
      <SetupWizard
        ownerName={user.title || user.username}
        onComplete={() => void refreshSetupStatus()}
        onSignOut={() => void logout()}
      />
    );
  }

  return (
    <div className="min-h-screen bg-plex-black font-plex flex flex-col relative">
      {/* Plex-style background pattern */}
      <div
        className="fixed inset-0"
        style={{
          backgroundColor: '#3f4245',
          backgroundImage: `url(${appUrl('static/images/backgrounds/plex-auth-bg.png')})`,
          backgroundSize: '100% 100%'
        }}
      ></div>
      {/* Dark overlay for better content readability */}
      <div className="absolute inset-0 bg-black/60"></div>
      <div className="relative z-10">
        <ScrollToTop />
        <IOSAppPromoBanner signedIn />
        <Header />
        <SideNavigation />
        <main 
          className="flex-1 transition-all duration-300 ease-in-out"
          style={marginStyle}
        >
        <Routes>
          <Route path="/" element={<RequestPage />} />
          <Route path="/discover" element={
            <ErrorBoundary>
              <DiscoverPage />
            </ErrorBoundary>
          } />
          <Route path="/list" element={
            <ErrorBoundary>
              <BrowseListsPage />
            </ErrorBoundary>
          } />
          <Route path="/list/:id" element={
            <ErrorBoundary>
              <ListDetailPage />
            </ErrorBoundary>
          } />
          {/* One route, so unsaved edits survive moving between settings pages and the overview. */}
          <Route path="/settings/:category?/:section?" element={
            <ErrorBoundary>
              <SettingsPage />
            </ErrorBoundary>
          } />
          <Route path="/notifications" element={
            <ErrorBoundary>
              <UserSettingsPage />
            </ErrorBoundary>
          } />
          <Route path="/personalization" element={
            <AuthGuard>
              <ErrorBoundary>
                <YourTastePage />
              </ErrorBoundary>
            </AuthGuard>
          } />
          <Route path="/personalization/profile" element={
            <AuthGuard>
              <ErrorBoundary>
                <YourTastePage />
              </ErrorBoundary>
            </AuthGuard>
          } />
          <Route path="/admin/users/:userId/taste" element={
            <AuthGuard requireAdmin={true}>
              <ErrorBoundary>
                <AdminUserTasteProfilePage />
              </ErrorBoundary>
            </AuthGuard>
          } />
          <Route path="/requests/:tab?" element={
            <ErrorBoundary>
              <RequestsPage />
            </ErrorBoundary>
          } />
          <Route path="/request-history" element={<Navigate to="/requests" replace />} />
          <Route path="/user-admin" element={
            <AuthGuard requireAdmin={true}>
              <ErrorBoundary>
                <SimpleUserAdminPage />
              </ErrorBoundary>
            </AuthGuard>
          } />
          <Route path="/nas-storage" element={<Navigate to="/storage" replace />} />
          <Route path="/storage" element={
            <AuthGuard requireAdmin={true}>
              <ErrorBoundary>
                <NASStoragePage />
              </ErrorBoundary>
            </AuthGuard>
          } />
          <Route path="/media/:plexRatingKey" element={
            <AuthGuard requireAdmin={true}>
              <ErrorBoundary>
                <PlexMediaDetailsPage />
              </ErrorBoundary>
            </AuthGuard>
          } />
          <Route path="/bulk-search" element={
            <AuthGuard requireAdmin={true}>
              <ErrorBoundary>
                <BulkTorrentSearch />
              </ErrorBoundary>
            </AuthGuard>
          } />
          <Route path="/watchlist" element={
            <AuthGuard>
              <WatchlistPage />
            </AuthGuard>
          } />
          <Route path="/movie/:id" element={<MovieDetailsPage />} />
          <Route path="/tv/:id" element={<TVShowDetailsPage />} />
          <Route path="/tv/:tvShowId/season/:seasonNumber" element={<SeasonDetailsPage />} />
          <Route path="/tv/:tvShowId/season/:seasonNumber/episode/:episodeNumber" element={<EpisodeDetailsPage />} />
          <Route path="/person/:id/:slug?" element={<PersonDetailsPage />} />
        </Routes>
        </main>
        {/* Mobile Bottom Navigation */}
        <BottomNavigation />
      </div>

      {/* Search Drawer */}
      <SearchDrawer />

      {/* Details Drawer (mobile/tablet) */}
      <DetailsDrawer />

      {/* Settings Drawer (mobile/tablet) - Global */}

      {/* NAS Storage Drawer (mobile/tablet) */}
      <NASStorageMobileDrawer />

      {/* Request History Drawer (mobile/tablet) */}
      <RequestHistoryDrawer />

      {/* Watchlist Drawer (mobile/tablet) */}
      <WatchlistDrawer />

      {/* Collections Drawer (mobile/tablet) */}
      <CollectionsDrawer />

      {/* Global Modals */}
      <RequestProcessingModal
        isOpen={state.modals.processingModal.isOpen}
        movieTitle={state.modals.processingModal.movieTitle || ''}
        moviePoster={state.modals.processingModal.moviePoster}
        mediaType={state.modals.processingModal.mediaType}
        steps={state.modals.processingModal.steps || []}
        torrentAvailability={state.modals.processingModal.torrentAvailability}
        isComplete={state.modals.processingModal.isComplete || false}
        onClose={modals.closeProcessingModal}
      />

      {/* Version Update Modal */}
      <VersionUpdateModal
        isOpen={hasNewVersion}
        onReload={reloadApp}
      />

      {/* Newly Available Announcement Modal */}
      <NewlyAvailableModal
        isOpen={state.modals.newlyAvailableModal.isOpen}
        requests={state.modals.newlyAvailableModal.requests}
        onDismiss={dismissNewlyAvailable}
      />

      {/* Performance Monitor (Dev Mode Only) */}
      <PerformanceMonitor />

      {/* Breakpoint Indicator (Dev Mode Only) - Hidden for now */}
      {/* <BreakpointIndicator /> */}

      {/* Global Toast Notifications */}
      <Toast />
    </div>
  );
};

function App() {
  // Base path comes from VITE_BASE_PATH at build time (default '/').
  const basename = ROUTER_BASENAME;
  
  return (
    <BrowserRouter basename={basename}>
      <UIProvider>
        <AuthProvider>
          <ServerEventsProvider>
            <DownloadingMoviesProvider>
              <DownloadingEpisodesProvider>
                <SettingsProvider>
                  <FollowsProvider>
                    <SideNavigationProvider>
                      <RequestProvider>
                        <UnifiedTVShowProvider>
                          <SearchProvider>
                            <DesktopSearchProvider>
                              <MovieCacheProvider>
                                <BreadcrumbProvider>
                                  <DetailsDrawerProvider>
                                    <WatchlistProvider>
                                      <AppContent />
                                    </WatchlistProvider>
                                  </DetailsDrawerProvider>
                                </BreadcrumbProvider>
                              </MovieCacheProvider>
                            </DesktopSearchProvider>
                          </SearchProvider>
                        </UnifiedTVShowProvider>
                      </RequestProvider>
                    </SideNavigationProvider>
                  </FollowsProvider>
                </SettingsProvider>
              </DownloadingEpisodesProvider>
            </DownloadingMoviesProvider>
          </ServerEventsProvider>
        </AuthProvider>
      </UIProvider>
    </BrowserRouter>
  );
}

export default App;