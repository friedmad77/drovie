import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { User, ChevronDown, Users, LogOut, Download, History, FindReplace, CloudSync, NotificationSettings, HardDrive, Search, MenuOpenIcon, Sparkles } from '../ui/icons';
import { useAuth } from '../../../features/authentication/AuthContext';
import { useSearch } from '../../contexts/SearchContext';
import { useUI } from '../../contexts/UIContext';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { useSideNavigation } from '../../contexts/SideNavigationContext';
import { useDesktopSearch } from '../../../features/search/unified/DesktopSearchContext';
import { UnifiedSearchInput } from '../../../features/search/unified/UnifiedSearchInput';
import { Tooltip } from '../ui/Tooltip';
import { useDownloadingMovies } from '../../../features/movies/contexts/DownloadingMoviesContext';
import { useDownloadingEpisodes } from '../../../features/tv-shows/contexts/DownloadingEpisodesContext';
import { PlexAvailabilityModal } from '../modals/PlexAvailabilityModal';
import { usePlexAvailabilityCheck } from '../../../shared/hooks/usePlexAvailabilityCheck';
import { BulkSearchFullDrawer } from '../../../features/admin/components/BulkSearchFullDrawer';
import { appUrl } from '../../utils/basePath';

export const Header: React.FC = () => {
  const { user, logout, isAuthenticated } = useAuth();
  const { clearSearchRef } = useSearch();
  const { modals: { openSearchDrawer } } = useUI();
  const { isMobile, isTablet, isDesktop } = useViewportDetection();
  const { bottomHeightStyle } = useSafeAreaInsets();
  const location = useLocation();
  const desktopSearch = useDesktopSearch();

  // Determine if we should show a page title instead of the logo
  const getPageTitle = (): string | null => {
    if (location.pathname === '/discover') return 'Discover';
    if (location.pathname === '/list' || location.pathname.startsWith('/list/')) return 'Collections';
    return null;
  };
  const pageTitle = getPageTitle();

  // Show mobile layout on mobile and tablet (< 1024px)
  const isMobileView = isMobile || isTablet;
  const { downloadingMovies, downloadingCount } = useDownloadingMovies();
  const { downloadingEpisodes, downloadingCount: episodeDownloadingCount } = useDownloadingEpisodes();
  const navigate = useNavigate();
  const { isExpanded, setIsExpanded, sidebarWidth } = useSideNavigation();
  // Desktop search field: left-aligned with the page content column
  // (sidebar width + the content's 32px gutter), but never closer than 16px
  // to the logo when the sidebar is collapsed.
  const headerLeftRef = useRef<HTMLDivElement>(null);
  const [searchOffset, setSearchOffset] = useState(16);
  useLayoutEffect(() => {
    const el = headerLeftRef.current;
    if (!el) return;
    const measure = () => setSearchOffset(Math.max(16, sidebarWidth + 32 - el.getBoundingClientRect().right));
    measure();
    // Re-measure when the logo image loads or the DEV badge changes the width.
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [sidebarWidth, isDesktop, isAuthenticated]);
  const {
    isModalOpen: isPlexModalOpen,
    isRunning: isPlexCheckingLoading,
    stats: plexStats,
    results: plexResults,
    isComplete: isPlexComplete,
    startCheck: startPlexCheck,
    closeModal: closePlexModal
  } = usePlexAvailabilityCheck();
  
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isUserMenuAnimating, setIsUserMenuAnimating] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [isBulkSearchDrawerOpen, setIsBulkSearchDrawerOpen] = useState(false);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);
  const userMenuPanelRef = useRef<HTMLDivElement>(null);
  const useBottomDrawer = isMobileView;

  // Pull-down-to-close gesture state for profile drawer
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef(0);
  const lastMoveYRef = useRef(0);
  const lastMoveTimeRef = useRef(0);
  const drawerHeightRef = useRef<number>(0);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);
  
  // Calculate total download counts
  const totalDownloadingCount = downloadingCount + episodeDownloadingCount;

  // Check if all active downloads are completed (100%). A COMPLETING
  // transfer keeps progress pinned at 100 during put.io's finalization
  // phase, so treat it as not-yet-complete to keep the ring spinning.
  const isTransferStillWorking = (status: string | undefined | null, progress: number) =>
    status === 'COMPLETING' || progress < 100;
  const allDownloadsComplete = (downloadingMovies.length > 0 || downloadingEpisodes.length > 0) &&
    !downloadingMovies.some(movie => isTransferStillWorking(movie.putioTransfer.status, movie.putioTransfer.progress)) &&
    !downloadingEpisodes.some(episode => isTransferStillWorking(episode.putioTransfer.status, episode.putioTransfer.progress));

  // All-stalled overrides the blue ring; if anything is still advancing the spinner should reflect that.
  const stillWorking = [
    ...downloadingMovies.filter(m => isTransferStillWorking(m.putioTransfer.status, m.putioTransfer.progress)),
    ...downloadingEpisodes.filter(e => isTransferStillWorking(e.putioTransfer.status, e.putioTransfer.progress)),
  ];
  const allDownloadsStalled = stillWorking.length > 0 && stillWorking.every(t => t.putioTransfer.isStalled);


  const openUserMenu = useCallback(() => {
    setIsUserMenuOpen(true);
    if (useBottomDrawer) {
      // Capture height for drag-close animation
      requestAnimationFrame(() => {
        const h = userMenuPanelRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || 400;
      });
      // Trigger animation after mount
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsUserMenuAnimating(true);
        });
      });
    }
  }, [useBottomDrawer]);

  const closeUserMenu = useCallback(() => {
    if (useBottomDrawer) {
      setIsUserMenuAnimating(false);
      // Wait for animation to complete before unmounting
      setTimeout(() => {
        setIsUserMenuOpen(false);
      }, 300);
    } else {
      setIsUserMenuOpen(false);
    }
  }, [useBottomDrawer]);

  // Determine if drag should start - only from handle area
  const shouldStartDrag = (target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;
    const startedOnHandle = Boolean(el?.closest?.('[data-profile-drawer-handle="true"]'));
    return startedOnHandle;
  };

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isUserMenuAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    // Prevent browser from interpreting this as a scroll gesture
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isUserMenuAnimating]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;
    e.preventDefault();

    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isDragging]);

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (!isDragging) return;
    if (e.pointerType !== 'touch') return;

    const h = drawerHeightRef.current || 400;
    const totalDelta = Math.max(0, dragOffsetY);

    // Velocity estimate (downward pixels/ms)
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    // Close if dragged far enough or fast enough
    const shouldClose = totalDelta > Math.min(100, h * 0.3) || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldClose) {
      closeUserMenu();
    }
  }, [dragOffsetY, closeUserMenu, isDragging]);

  // Calculate drawer transform
  const getDrawerTransform = () => {
    if (!isUserMenuAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${Math.max(0, dragOffsetY)}px)`;
    return 'translateY(0)';
  };

  // Calculate backdrop opacity
  const getBackdropOpacity = () => {
    if (!isUserMenuAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || 400;
    const progress = Math.min(dragOffsetY / (h * 0.5), 1);
    return 1 - progress;
  };

  const toggleUserMenu = useCallback(() => {
    if (isUserMenuOpen) {
      closeUserMenu();
      return;
    }
    openUserMenu();
  }, [closeUserMenu, isUserMenuOpen, openUserMenu]);

  const handleLogout = useCallback(() => {
    logout();
    closeUserMenu();
  }, [closeUserMenu, logout]);

  const { modals: { openRequestHistoryDrawer, openNASStorageDrawer } } = useUI();

  const handleNavigateFromMenu = useCallback((path: string, options?: { clearSearch?: boolean }) => {
    if (options?.clearSearch) {
      clearSearchRef.current();
    }
    closeUserMenu();

    // Open request history in drawer on mobile, navigate on desktop
    if (path === '/request-history' && useBottomDrawer) {
      setTimeout(() => openRequestHistoryDrawer(), 300);
    } else if (path === '/nas-storage' && useBottomDrawer) {
      setTimeout(() => openNASStorageDrawer(), 300);
    } else if (useBottomDrawer) {
      setTimeout(() => navigate(path), 300);
    } else {
      navigate(path);
    }
  }, [clearSearchRef, closeUserMenu, navigate, useBottomDrawer, openRequestHistoryDrawer, openNASStorageDrawer]);

  const handleLogoClick = (e: React.MouseEvent) => {
    e.preventDefault();
    // Clear the search
    clearSearchRef.current();
    // Navigate to home
    navigate('/');
  };

  const handlePlexAvailabilityCheck = async () => {
    if (isPlexCheckingLoading) return;
    await startPlexCheck();
  };

  const handleTorrentAvailabilityCheck = () => {
    // Navigate to bulk search page with autostart parameter
    navigate('/bulk-search?autostart=true');
  };

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const clickedButton = !!(userMenuButtonRef.current && userMenuButtonRef.current.contains(target));
      const clickedPanel = !!(userMenuPanelRef.current && userMenuPanelRef.current.contains(target));
      if (!clickedButton && !clickedPanel) {
        closeUserMenu();
      }
    };

    if (isUserMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [closeUserMenu, isUserMenuOpen]);

  // Handle escape key
  useEffect(() => {
    if (!isUserMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeUserMenu();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeUserMenu, isUserMenuOpen]);

  // Prevent background scroll when bottom drawer is open
  useEffect(() => {
    if (!isUserMenuOpen || !useBottomDrawer) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isUserMenuOpen, useBottomDrawer]);

  // Reset image error when user changes
  useEffect(() => {
    setImageError(false);
  }, [user?.thumb]);

  // Update document title based on environment
  useEffect(() => {
    const baseTitle = "Drovie";
    const isDevelopment = import.meta.env.DEV;
    document.title = isDevelopment ? `[DEV] ${baseTitle}` : baseTitle;
  }, []);

  return (
    <header
      data-app-header="true"
      className="fixed left-0 right-0 z-[200] bg-plex-dark/80 supports-[backdrop-filter]:bg-plex-dark/60 backdrop-blur-xl border-b border-white/10 shadow-lg shadow-black/20"
      style={{
        pointerEvents: 'auto',
        // Shifted down by IOSAppPromoBanner when it is visible (defaults to 0).
        top: 'var(--promo-banner-h, 0px)',
        // iOS PWA: extend header background into the status-bar safe area
        paddingTop: 'var(--safe-area-inset-top)',
        // Just the header itself (not including the banner offset).
        height: 'var(--app-header-self-height)'
      }}
    >
      <div className={`w-full ${isAuthenticated && isDesktop ? 'pl-0 pr-0' : 'px-4 sm:px-6 lg:px-8'}`}>
        <div className="flex justify-between items-center h-16">
          <div ref={headerLeftRef} className="flex items-center flex-shrink-0">
            {/* Hamburger Menu Button - Desktop Only */}
            {isAuthenticated && isDesktop && (
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                className="flex items-center justify-center transition-colors duration-200 text-gray-300 hover:text-white"
                aria-label={isExpanded ? 'Collapse navigation' : 'Expand navigation'}
                style={{ 
                  marginLeft: '8px', // mx-2 equivalent (8px) to match sidebar
                  paddingLeft: '16px', // px-4 equivalent (16px) to match sidebar icon position
                  paddingRight: '16px',
                  paddingTop: '12px', // py-3 equivalent to match sidebar
                  paddingBottom: '12px',
                  width: '56px', // Increased to accommodate larger icon
                  minWidth: '56px'
                }}
              >
                <MenuOpenIcon
                  className={`w-8 h-8 transition-transform duration-200 ${isExpanded ? '' : '-scale-x-100'}`}
                  style={{ width: '32px', height: '32px' }}
                />
              </button>
            )}
            
            {isAuthenticated && isDesktop && <div className="w-3" />}
            
            {pageTitle && isMobileView ? (
              // Show page title instead of logo on Discover and Lists pages (mobile/tablet only)
              <Link to="/" onClick={handleLogoClick} className="flex items-center hover:opacity-80 transition-opacity duration-200">
                <h1 className="text-2xl sm:text-3xl font-bold text-white leading-8">{pageTitle}</h1>
                {import.meta.env.DEV && (
                  <span className="ml-3 badge-plex-orange">
                    DEV
                  </span>
                )}
              </Link>
            ) : (
              // Show logo on all pages (desktop always shows logo)
              <Link to="/" onClick={handleLogoClick} className="flex items-center hover:opacity-80 transition-opacity duration-200">
                <img
                  src={appUrl('static/images/logos/drovie-wordmark.svg')}
                  alt="Drovie"
                  className="h-[22px] w-auto"
                  onError={(e) => {
                    // Fallback to text if image doesn't exist
                    const target = e.target as HTMLImageElement;
                    target.style.display = 'none';
                    const textDiv = document.createElement('div');
                    textDiv.className = 'flex items-center text-2xl font-semibold tracking-tight text-white';
                    textDiv.textContent = 'Drovie';
                    target.parentNode?.insertBefore(textDiv, target.nextSibling);
                  }}
                />
                {import.meta.env.DEV && (
                  <span className="ml-3 badge-plex-orange">
                    DEV
                  </span>
                )}
              </Link>
            )}
          </div>

          {/* Center: the search field, always in the header on desktop */}
          {isAuthenticated && isDesktop && (
            <div className="hidden lg:flex flex-1 min-w-0 items-center justify-start mr-4" style={{ marginLeft: searchOffset }}>
              <UnifiedSearchInput search={desktopSearch} compact recentsDropdown className="max-w-2xl" />
            </div>
          )}

          <nav className={`flex items-center gap-3 flex-shrink-0 ${isAuthenticated && isDesktop ? 'pr-4 sm:pr-6 lg:pr-8' : ''}`}>
            {/* Mobile: Search Button (opens drawer) */}
            {isAuthenticated && isMobileView && (
              <Tooltip content="Search" position="bottom">
                <button
                  onClick={openSearchDrawer}
                  className="p-2 transition-colors duration-200 text-gray-300 hover:text-white"
                >
                  <Search className="w-6 h-6" />
                </button>
              </Tooltip>
            )}

            {/* Admin Availability Check Buttons - Desktop only */}
            {isAuthenticated && user?.isAdmin && isDesktop && (
              <div className="flex items-center gap-3 pl-3">
                {/* Plex Availability Check Button */}
                <Tooltip
                  content={isPlexCheckingLoading ? "Checking Plex availability..." : "Check Plex availability"}
                  position="bottom"
                >
                  <button
                    onClick={handlePlexAvailabilityCheck}
                    disabled={isPlexCheckingLoading}
                    className={`p-2 transition-colors duration-200 ${
                      isPlexCheckingLoading
                        ? 'text-gray-500 cursor-not-allowed'
                        : 'text-gray-300 hover:text-white'
                    }`}
                  >
                    <CloudSync className={`w-6 h-6 ${isPlexCheckingLoading ? 'animate-spin' : ''}`} />
                  </button>
                </Tooltip>

                {/* Torrent Availability Check Button */}
                <Tooltip
                  content="Check torrent availability"
                  position="bottom"
                >
                  <button
                    onClick={handleTorrentAvailabilityCheck}
                    className="p-2 transition-colors duration-200 text-gray-300 hover:text-white"
                  >
                    <Download className="w-6 h-6" />
                  </button>
                </Tooltip>
              </div>
            )}
            
            {isAuthenticated && (
              <div className="relative">
                <button
                  ref={userMenuButtonRef}
                  onClick={toggleUserMenu}
                  className="flex items-center space-x-2 p-2 transition-colors duration-200 text-gray-300 hover:text-white"
                >
                  <div className="flex-shrink-0 relative">
                    {/* Progress ring around profile image */}
                    {user?.isAdmin && totalDownloadingCount > 0 && (
                      <div
                        className={`absolute -inset-1 rounded-full ${allDownloadsComplete || allDownloadsStalled ? '' : 'animate-spin'}`}
                        style={{
                          animationDuration: allDownloadsComplete || allDownloadsStalled ? '0s' : '2s',
                          background: allDownloadsComplete
                            ? `conic-gradient(from 0deg, #3b82f6 0deg, #3b82f6 360deg, #3b82f6 360deg)`
                            : allDownloadsStalled
                              ? `conic-gradient(from 0deg, #d97706 0deg, #d97706 270deg, transparent 270deg, transparent 360deg)`
                              : `conic-gradient(from 0deg, #3b82f6 0deg, #3b82f6 270deg, transparent 270deg, transparent 360deg)`,
                          padding: '2px'
                        }}
                      >
                        <div className="w-full h-full rounded-full bg-plex-dark"></div>
                      </div>
                    )}
                    {user?.thumb && !imageError ? (
                      <img
                        src={user.thumb}
                        alt={user.title || user.username}
                        className="h-8 w-8 rounded-full object-cover border border-plex-gray-light relative z-10"
                        onError={() => setImageError(true)}
                      />
                    ) : (
                      <User className="h-8 w-8 text-gray-400 relative z-10" />
                    )}
                  </div>
                  <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform duration-200 ${isUserMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {/* Desktop: Dropdown Menu */}
                {isUserMenuOpen && !useBottomDrawer && (
                  <div
                    ref={userMenuPanelRef}
                    className="absolute right-0 mt-2 w-56 bg-plex-dark border border-plex-gray rounded-lg shadow-xl z-[250]"
                  >
                    <div className="py-1">
                      {/* 1. Bulk Torrent Search - Admin only */}
                      {user?.isAdmin && (
                        <Link
                          to="/bulk-search"
                          onClick={() => closeUserMenu()}
                          className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                        >
                          <FindReplace className="h-4 w-4 mr-3 flex-shrink-0" />
                          Bulk Torrent Search
                        </Link>
                      )}
                      {/* 2. Check Plex Availability - Admin only */}
                      {user?.isAdmin && (
                        <button
                          onClick={() => {
                            closeUserMenu();
                            handlePlexAvailabilityCheck();
                          }}
                          disabled={isPlexCheckingLoading}
                          className={`w-full flex items-center px-4 py-2 text-sm transition-colors duration-200 ${
                            isPlexCheckingLoading
                              ? 'text-gray-500 cursor-not-allowed'
                              : 'text-gray-300 hover:text-white hover:bg-plex-gray'
                          }`}
                        >
                          <CloudSync className={`h-4 w-4 mr-3 flex-shrink-0 ${isPlexCheckingLoading ? 'animate-spin' : ''}`} />
                          {isPlexCheckingLoading ? 'Checking Plex...' : 'Check Plex Availability'}
                        </button>
                      )}
                      {/* 3. User Admin - Admin only */}
                      {user?.isAdmin && (
                        <Link
                          to="/user-admin"
                          onClick={() => closeUserMenu()}
                          className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                        >
                          <Users className="h-4 w-4 mr-3 flex-shrink-0" />
                          User Admin
                        </Link>
                      )}
                      {/* 4. Notification Settings */}
                      <Link
                        to="/notifications"
                        onClick={() => closeUserMenu()}
                        className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                      >
                        <NotificationSettings className="h-4 w-4 mr-3 flex-shrink-0" />
                        Notification Settings
                      </Link>
                      {/* 4b. Personalization */}
                      <Link
                        to="/personalization"
                        onClick={() => closeUserMenu()}
                        className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                      >
                        <Sparkles className="h-4 w-4 mr-3 flex-shrink-0" />
                        Personalization
                      </Link>
                      {/* 4c. Your Taste Profile */}
                      <Link
                        to="/personalization/profile"
                        onClick={() => closeUserMenu()}
                        className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                      >
                        <Sparkles className="h-4 w-4 mr-3 flex-shrink-0" />
                        Your Taste Profile
                      </Link>
                      {/* 5. Request History */}
                      {useBottomDrawer ? (
                        <button
                          onClick={() => {
                            closeUserMenu();
                            setTimeout(() => openRequestHistoryDrawer(), 300);
                          }}
                          className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                        >
                          <History className="h-4 w-4 mr-3 flex-shrink-0" />
                          Request History
                        </button>
                      ) : (
                        <Link
                          to="/request-history"
                          onClick={() => closeUserMenu()}
                          className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                        >
                          <History className="h-4 w-4 mr-3 flex-shrink-0" />
                          Request History
                        </Link>
                      )}
                      {/* 6. NAS Storage - Admin only */}
                      {user?.isAdmin && (
                        <Link
                          to="/nas-storage"
                          onClick={() => closeUserMenu()}
                          className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                        >
                          <HardDrive className="h-4 w-4 mr-3 flex-shrink-0" />
                          NAS Storage
                        </Link>
                      )}
                      {/* 8. Logout */}
                      <button
                        onClick={handleLogout}
                        className="w-full flex items-center px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-plex-gray transition-colors duration-200"
                      >
                        <LogOut className="h-4 w-4 mr-3 flex-shrink-0" />
                        Logout
                      </button>
                    </div>
                  </div>
                )}

                {/* Mobile/Tablet: Bottom Drawer */}
                {isUserMenuOpen && useBottomDrawer && createPortal(
                  <div className="fixed inset-0 z-[9999]">
                    {/* Backdrop */}
                    <div
                      className="absolute inset-0 bg-black/60 transition-opacity duration-300"
                      style={{ opacity: getBackdropOpacity() }}
                      onClick={closeUserMenu}
                    />

                    {/* Drawer */}
                    <div
                      ref={userMenuPanelRef}
                      onPointerDown={onPointerDown}
                      onPointerMove={onPointerMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      className={`absolute bottom-0 left-0 right-0 bg-black/40 backdrop-blur-xl rounded-t-2xl shadow-2xl border-t border-white/20 transition-transform ease-out ${
                        isDragging ? 'duration-0' : 'duration-300'
                      }`}
                      style={{
                        transform: getDrawerTransform(),
                        touchAction: isDragging ? 'none' : 'pan-y',
                      }}
                    >
                      {/* Handle bar - draggable area */}
                      <div
                        className="cursor-grab active:cursor-grabbing"
                        data-profile-drawer-handle="true"
                        style={{ touchAction: 'none' }}
                      >
                        <div className="flex justify-center pt-3 pb-2">
                          <div className="w-10 h-1 bg-gray-600 rounded-full" />
                        </div>

                        {/* User header */}
                        <div className="px-4 pb-3 border-b border-white/10 flex items-center gap-3">
                          {/* Profile image */}
                          <div className="flex-shrink-0">
                            {user?.thumb && !imageError ? (
                              <img
                                src={user.thumb}
                                alt={user.title || user.username}
                                className="h-10 w-10 rounded-full object-cover border border-white/20"
                                onError={() => setImageError(true)}
                              />
                            ) : (
                              <div className="h-10 w-10 rounded-full bg-gray-700 flex items-center justify-center border border-white/20">
                                <User className="h-5 w-5 text-gray-400" />
                              </div>
                            )}
                          </div>
                          {/* User info */}
                          <div className="flex-1 min-w-0">
                            <p className="text-white font-medium text-sm">
                              {user?.title || user?.username || 'Account'}
                            </p>
                            {user?.username && user?.title && (
                              <p className="text-gray-400 text-xs truncate">{user.username}</p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="px-4 pb-8 pt-3">
                        {/* 1. Bulk Torrent Search - Admin only */}
                        {user?.isAdmin && (
                          <button
                            onClick={() => {
                              closeUserMenu();
                              // Wait for profile drawer to fully close before opening bulk search
                              // Profile drawer unmounts after 300ms, so wait 350ms
                              setTimeout(() => {
                                setIsBulkSearchDrawerOpen(true);
                              }, 350);
                            }}
                            className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-gray-200 bg-white/5 hover:bg-white/10"
                          >
                            <FindReplace className="h-5 w-5 flex-shrink-0" />
                            <span>Bulk Torrent Search</span>
                          </button>
                        )}

                        {/* 2. Check Plex Availability - Admin only */}
                        {user?.isAdmin && (
                          <button
                            onClick={() => {
                              closeUserMenu();
                              handlePlexAvailabilityCheck();
                            }}
                            disabled={isPlexCheckingLoading}
                            className={`w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors ${
                              isPlexCheckingLoading
                                ? 'text-gray-500 bg-white/5 cursor-not-allowed'
                                : 'text-gray-200 bg-white/5 hover:bg-white/10'
                            }`}
                          >
                            <CloudSync className={`h-5 w-5 flex-shrink-0 ${isPlexCheckingLoading ? 'animate-spin' : ''}`} />
                            <span>{isPlexCheckingLoading ? 'Checking Plex...' : 'Check Plex Availability'}</span>
                          </button>
                        )}

                        {/* 3. User Admin - Admin only */}
                        {user?.isAdmin && (
                          <button
                            onClick={() => handleNavigateFromMenu('/user-admin')}
                            className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-gray-200 bg-white/5 hover:bg-white/10"
                          >
                            <Users className="h-5 w-5 flex-shrink-0" />
                            <span>User Admin</span>
                          </button>
                        )}

                        {/* 4. Notification Settings */}
                        <button
                          onClick={() => handleNavigateFromMenu('/notifications')}
                          className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-gray-200 bg-white/5 hover:bg-white/10"
                        >
                          <NotificationSettings className="h-5 w-5 flex-shrink-0" />
                          <span>Notification Settings</span>
                        </button>

                        {/* 4b. Personalization */}
                        <button
                          onClick={() => handleNavigateFromMenu('/personalization')}
                          className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-gray-200 bg-white/5 hover:bg-white/10"
                        >
                          <Sparkles className="h-5 w-5 flex-shrink-0" />
                          <span>Personalization</span>
                        </button>

                        {/* 4c. Your Taste Profile */}
                        <button
                          onClick={() => handleNavigateFromMenu('/personalization/profile')}
                          className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-gray-200 bg-white/5 hover:bg-white/10"
                        >
                          <Sparkles className="h-5 w-5 flex-shrink-0" />
                          <span>Your Taste Profile</span>
                        </button>

                        {/* 5. Request History */}
                        <button
                          onClick={() => handleNavigateFromMenu('/request-history')}
                          className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-gray-200 bg-white/5 hover:bg-white/10"
                        >
                          <History className="h-5 w-5 flex-shrink-0" />
                          <span>Request History</span>
                        </button>

                        {/* 6. NAS Storage - Admin only */}
                        {user?.isAdmin && (
                          <button
                            onClick={() => handleNavigateFromMenu('/nas-storage')}
                            className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-gray-200 bg-white/5 hover:bg-white/10"
                          >
                            <HardDrive className="h-5 w-5 flex-shrink-0" />
                            <span>NAS Storage</span>
                          </button>
                        )}

                        {/* 8. Logout */}
                        <button
                          onClick={handleLogout}
                          className="w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2 transition-colors text-red-300 bg-red-900/20 hover:bg-red-900/40"
                        >
                          <LogOut className="h-5 w-5 flex-shrink-0" />
                          <span>Logout</span>
                        </button>
                      </div>

                      {/* Safe area padding - uses JS-measured value to avoid iOS PWA bugs */}
                      <div style={bottomHeightStyle} />
                    </div>
                  </div>,
                  document.body
                )}
              </div>
            )}
          </nav>
        </div>
      </div>
      
      {/* Plex Availability Modal */}
      <PlexAvailabilityModal
        isOpen={isPlexModalOpen}
        stats={plexStats}
        results={plexResults}
        isComplete={isPlexComplete}
        onClose={closePlexModal}
      />

      {/* Bulk Search Full Drawer (Mobile) */}
      <BulkSearchFullDrawer
        isOpen={isBulkSearchDrawerOpen}
        onClose={() => setIsBulkSearchDrawerOpen(false)}
      />
    </header>
  );
};