import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, Ban, Trash2, Calendar, User, AlertCircle } from '../../../shared/components/ui/icons';
import { categories, CategoryId, SectionId } from '../config/categories';
import { getSettingsForSection } from '../utils/settingsGrouping';
import { Setting, JackettStatus, PutioStatus, AvailabilityStatus } from '../../../shared/types/settings';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';
import { SettingsSectionRenderer } from './SettingsSectionRenderer';
import { SetupReminderBanner } from './SetupReminderBanner';
import { useSetupReminders } from '../../../shared/hooks/useSetupReminders';
import { ReminderDot } from '../../../shared/components/ui/ReminderDot';
import { categoryHasReminder, remindersForSection } from '../../../shared/utils/setupPaths';
import { Button } from '../../../shared/components/ui/Button';
import api from '../../../shared/utils/apiClient';
import type { BlockedMovieResponse } from '../../../shared/utils/apiTypes';

interface SettingsMobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  settings: Setting[];
  formData?: { [key: string]: string };
  onSettingChange?: (key: string, value: string) => void;
  jackettStatus?: JackettStatus | null;
  putioStatus?: PutioStatus | null;
  availabilityStatus?: AvailabilityStatus | null;
  onTestJackett?: () => Promise<void>;
  onTestPutio?: () => Promise<void>;
  onTestPlex?: () => Promise<void>;
  onTestEmail?: (email: string) => Promise<void>;
  onTestSmtpEmail?: (email: string) => Promise<void>;
  onTestResendEmail?: (email: string, templates?: string[]) => Promise<void>;
  onClearCache?: () => Promise<void>;
  onRefreshPutioStatus?: () => Promise<void>;
  onPlexSyncStatusUpdate?: (message: string) => void;
}

type NavigationScreen = 'categories' | 'sections' | 'details' | 'blocked_movies';

interface NavigationState {
  screen: NavigationScreen;
  categoryId?: CategoryId;
  sectionId?: SectionId;
}

/**
 * Mobile settings drawer with full-screen navigation stack
 * Categories List → Sections List → Section Details
 * Features slide-in animations and full-screen height
 */
export const SettingsMobileDrawer: React.FC<SettingsMobileDrawerProps> = ({
  isOpen,
  onClose,
  settings,
  formData = {},
  onSettingChange = () => {},
  jackettStatus,
  putioStatus,
  availabilityStatus,
  onTestJackett,
  onTestPutio,
  onTestPlex,
  onTestEmail,
  onTestSmtpEmail,
  onTestResendEmail,
  onClearCache,
  onRefreshPutioStatus,
  onPlexSyncStatusUpdate
}) => {
  const { isMobile, isTablet } = useViewportDetection();
  // The settings drawer is admin-only.
  const { reminders } = useSetupReminders(true);
  const [navigationStack, setNavigationStack] = useState<NavigationState[]>([
    { screen: 'categories' }
  ]);
  const [isAnimating, setIsAnimating] = useState(false);
  const [slideDirection, setSlideDirection] = useState<'left' | 'right' | 'none'>('none');
  const [animationPhase, setAnimationPhase] = useState<'idle' | 'setup' | 'animating'>('idle');
  const prevIndexRef = useRef(0);
  const [headerOpacity, setHeaderOpacity] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const scrollHandlerRef = useRef<(() => void) | null>(null);

  // Pull-down-to-close gesture state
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

  // Blocked movies state for mobile inline view
  const [blockedMovies, setBlockedMovies] = useState<BlockedMovieResponse[]>([]);
  const [blockedMoviesLoading, setBlockedMoviesLoading] = useState(false);
  const [blockedMoviesError, setBlockedMoviesError] = useState<string | null>(null);
  const [unblockingIds, setUnblockingIds] = useState<Set<number>>(new Set());

  // Calculate currentIndex early so it can be used in effects
  const currentIndex = navigationStack.length > 0 ? navigationStack.length - 1 : 0;
  
  // Reset header opacity when navigation changes
  useEffect(() => {
    setHeaderOpacity(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [currentIndex]);
  
  // Handle scroll events for header glass effect
  // Re-runs when isOpen or currentIndex changes (new screen = new scroll container)
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    // Small delay to ensure the new screen's ref is attached
    const timeoutId = setTimeout(() => {
      const scrollContainer = scrollContainerRef.current;
      if (!scrollContainer) return;

      const handleScroll = () => {
        const scrollTop = scrollContainer.scrollTop;
        // Calculate header opacity based on scroll (same as DetailsDrawer)
        const threshold = 150; // Pixels to scroll before header is fully visible
        const opacity = Math.min(1, Math.max(0, scrollTop / threshold));
        setHeaderOpacity(opacity);
      };

      // Store handler in ref for cleanup
      scrollHandlerRef.current = handleScroll;

      // Attach scroll listener
      scrollContainer.addEventListener('scroll', handleScroll, { passive: true });

      // Initial check
      handleScroll();
    }, 50);

    // Cleanup: remove listener when effect re-runs or drawer closes
    return () => {
      clearTimeout(timeoutId);
      const scrollContainer = scrollContainerRef.current;
      if (scrollHandlerRef.current && scrollContainer) {
        scrollContainer.removeEventListener('scroll', scrollHandlerRef.current);
        scrollHandlerRef.current = null;
      }
    };
  }, [isOpen, currentIndex]);
  
  // Initialize prevIndexRef to match initial stack
  useEffect(() => {
    if (navigationStack.length > 0 && currentIndex === 0) {
      prevIndexRef.current = 0;
    }
  }, [navigationStack.length, currentIndex]);

  // Reset navigation when drawer closes, initialize when opens
  useEffect(() => {
    if (!isOpen) {
      setNavigationStack([{ screen: 'categories' }]);
      setAnimationPhase('idle');
      setSlideDirection('none');
      prevIndexRef.current = 0;
    } else if (navigationStack.length === 0) {
      // Ensure stack is initialized when drawer opens
      setNavigationStack([{ screen: 'categories' }]);
      prevIndexRef.current = 0;
    }
  }, [isOpen]);

  // Handle drawer open animation
  useEffect(() => {
    if (isOpen) {
      // Set animating immediately for drawer to be visible
      setIsAnimating(true);
    } else {
      setIsAnimating(false);
    }
  }, [isOpen]);

  // Handle slide animations - ensure both screens are positioned correctly before animating
  useLayoutEffect(() => {
    if (animationPhase === 'setup' && navigationStack.length > 0) {
      // Reset scroll position
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      // Wait for next frame to ensure DOM is updated with new screen, then start animation
      const timeoutId = setTimeout(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setAnimationPhase('animating');
          });
        });
      }, 0);
      return () => clearTimeout(timeoutId);
    }
  }, [animationPhase, navigationStack.length]);

  // Handle animation completion
  useEffect(() => {
    if (animationPhase === 'animating') {
      const timer = setTimeout(() => {
        setAnimationPhase('idle');
        setSlideDirection('none');
        prevIndexRef.current = currentIndex;
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [animationPhase, currentIndex]);

  // Capture drawer height when it opens
  useEffect(() => {
    if (isAnimating && drawerRef.current) {
      requestAnimationFrame(() => {
        const h = drawerRef.current?.getBoundingClientRect().height;
        drawerHeightRef.current = h || window.innerHeight * 0.9;
      });
    }
  }, [isAnimating]);

  // Determine if drag should start - ONLY from the handle
  const shouldStartDrag = useCallback((target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;
    const startedOnHandle = Boolean(el?.closest?.('[data-settings-drawer-handle="true"]'));
    return startedOnHandle;
  }, [isTouchDevice]);

  const handleClose = useCallback(() => {
    setIsAnimating(false);
    setTimeout(() => {
      setNavigationStack([{ screen: 'categories' }]);
      onClose();
    }, 300);
  }, [onClose]);

  const onPointerDownPanel = useCallback((e: React.PointerEvent) => {
    if (!isAnimating) return;
    if (e.pointerType !== 'touch') return;
    if (!shouldStartDrag(e.target)) return;

    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffsetY(0);
    dragStartYRef.current = e.clientY;
    lastMoveYRef.current = e.clientY;
    lastMoveTimeRef.current = performance.now();
  }, [isAnimating, shouldStartDrag]);

  const onPointerMovePanel = useCallback((e: React.PointerEvent) => {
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

    const h = drawerHeightRef.current || window.innerHeight * 0.9;
    const totalDelta = Math.max(0, dragOffsetY);

    // Velocity estimate (downward pixels/ms)
    const now = performance.now();
    const dt = Math.max(1, now - lastMoveTimeRef.current);
    const dy = e.clientY - lastMoveYRef.current;
    const velocity = Math.max(0, dy / dt);

    // Close if dragged far enough or fast enough
    const shouldCloseDrawer = totalDelta > Math.min(160, h * 0.4) || velocity > 0.8;
    setIsDragging(false);
    setDragOffsetY(0);

    if (shouldCloseDrawer) {
      handleClose();
    }
  }, [dragOffsetY, handleClose, isDragging]);

  // Only show on mobile/tablet
  if (!isMobile && !isTablet) {
    return null;
  }

  const currentState = navigationStack[currentIndex] || { screen: 'categories' as NavigationScreen };

  const getDrawerTransform = () => {
    if (!isAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${Math.max(0, dragOffsetY)}px)`;
    return 'translateY(0)';
  };

  const getBackdropOpacity = () => {
    if (!isAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || window.innerHeight * 0.9;
    const progress = Math.min(dragOffsetY / (h * 0.4), 1);
    return 1 - progress;
  };

  const navigateToSections = (categoryId: CategoryId) => {
    prevIndexRef.current = currentIndex;
    setSlideDirection('right');
    setAnimationPhase('setup');
    setNavigationStack(prev => [...prev, { screen: 'sections', categoryId }]);
  };

  const navigateToDetails = (sectionId: SectionId) => {
    const category = categories.find(c => 
      c.sections.some(s => s.id === sectionId)
    );
    if (category) {
      prevIndexRef.current = currentIndex;
      setSlideDirection('right');
      setAnimationPhase('setup');
      setNavigationStack(prev => [...prev, { 
        screen: 'details', 
        categoryId: category.id, 
        sectionId 
      }]);
    }
  };

  const navigateBack = () => {
    if (navigationStack.length > 1) {
      prevIndexRef.current = currentIndex;
      setSlideDirection('left');
      setAnimationPhase('setup');
      setNavigationStack(prev => prev.slice(0, -1));
    } else {
      handleClose();
    }
  };

  const navigateToBlockedMovies = () => {
    prevIndexRef.current = currentIndex;
    setSlideDirection('right');
    setAnimationPhase('setup');
    setNavigationStack(prev => [...prev, { screen: 'blocked_movies' }]);
    // Fetch blocked movies when navigating
    fetchBlockedMovies();
  };

  const fetchBlockedMovies = async () => {
    setBlockedMoviesLoading(true);
    setBlockedMoviesError(null);
    try {
      const movies = await api.getBlockedMovies();
      setBlockedMovies(movies);
    } catch (err) {
      console.error('Failed to fetch blocked movies:', err);
      setBlockedMoviesError('Failed to load blocked movies');
    } finally {
      setBlockedMoviesLoading(false);
    }
  };

  const handleUnblockMovie = async (movieId: number, title: string) => {
    if (!confirm(`Are you sure you want to unblock "${title}"?`)) {
      return;
    }

    try {
      setUnblockingIds(prev => new Set(prev).add(movieId));
      await api.unblockMovie(movieId);
      setBlockedMovies(prev => prev.filter(movie => movie.tmdb_id !== movieId));
    } catch (err) {
      console.error('Error unblocking movie:', err);
      alert(`Failed to unblock "${title}"`);
    } finally {
      setUnblockingIds(prev => {
        const newSet = new Set(prev);
        newSet.delete(movieId);
        return newSet;
      });
    }
  };

  const getScreenTransform = (index: number): string => {
    const isCurrent = index === currentIndex;
    const isPrevious = index === prevIndexRef.current && index !== currentIndex;

    // During setup phase: position screens for animation
    if (animationPhase === 'setup') {
      if (isCurrent) {
        // New screen starts off-screen
        return slideDirection === 'right' ? 'translateX(100%)' : slideDirection === 'left' ? 'translateX(-100%)' : 'translateX(0)';
      }
      if (isPrevious) {
        // Previous screen stays in place initially
        return 'translateX(0)';
      }
      // Other screens stay off-screen
      return index < currentIndex ? 'translateX(-100%)' : 'translateX(100%)';
    }

    // During animating phase: animate both screens together
    if (animationPhase === 'animating') {
      if (isCurrent) {
        // New screen slides into view
        return 'translateX(0)';
      }
      if (isPrevious) {
        // Previous screen slides out
        return slideDirection === 'right' ? 'translateX(-100%)' : slideDirection === 'left' ? 'translateX(100%)' : 'translateX(0)';
      }
      // Other screens stay off-screen
      return index < currentIndex ? 'translateX(-100%)' : 'translateX(100%)';
    }

    // Idle phase: show current screen, hide others
    if (isCurrent) {
      return 'translateX(0)';
    }
    return index < currentIndex ? 'translateX(-100%)' : 'translateX(100%)';
  };

  const renderCategoriesScreen = () => {
    // Show all categories - they all have sections that should be visible
    return (
      <div className="py-2" style={{ backgroundColor: 'transparent' }}>
        {categories.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-white">No categories found</p>
          </div>
        ) : (
          categories.map((category, index) => {
            return (
              <div key={category.id}>
                <button
                  onClick={() => navigateToSections(category.id)}
                  className="w-full flex items-center justify-between py-4 text-left active:opacity-70 transition-opacity"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-white font-medium flex items-center gap-2">
                      {category.name}
                      {categoryHasReminder(reminders, category.id) && <ReminderDot label="Has a skipped setup step" />}
                    </div>
                    <div className="text-sm text-gray-400 mt-0.5 truncate">{category.description}</div>
                  </div>
                  <ChevronLeft className="h-5 w-5 text-gray-500 rotate-180 transform flex-shrink-0 ml-3" />
                </button>
                {index < categories.length - 1 && (
                  <div className="h-px bg-white/10" />
                )}
              </div>
            );
          })
        )}
      </div>
    );
  };

  const renderSectionsScreen = () => {
    const category = categories.find(c => c.id === currentState.categoryId);
    if (!category) return null;

    // Filter visible sections first
    const visibleSections = category.sections.filter((section) => {
      const sectionSettings = getSettingsForSection(settings, section.id);
      return sectionSettings.length > 0 ||
        section.id === 'plex_sync' ||
        section.id === 'push_notifications' ||
        section.id === 'notification_templates' ||
        section.id === 'login_security' ||
        section.id === 'cache_management';
    });

    return (
      <div className="py-2">
        {visibleSections.map((section, index) => {
          return (
            <div key={section.id}>
              <button
                onClick={() => navigateToDetails(section.id)}
                className="w-full flex items-center justify-between py-4 text-left active:opacity-70 transition-opacity"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-white font-medium flex items-center gap-2">
                    {section.name}
                    {remindersForSection(reminders, category.id, section.id).length > 0 && <ReminderDot label="Skipped setup step" />}
                  </div>
                  {section.description && (
                    <div className="text-sm text-gray-400 mt-0.5 truncate">{section.description}</div>
                  )}
                </div>
                <ChevronLeft className="h-5 w-5 text-gray-500 rotate-180 transform flex-shrink-0 ml-3" />
              </button>
              {index < visibleSections.length - 1 && (
                <div className="h-px bg-white/10" />
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderDetailsScreen = () => {
    const category = categories.find(c => c.id === currentState.categoryId);
    const section = category?.sections.find(s => s.id === currentState.sectionId);
    
    if (!category || !section || !currentState.sectionId) {
      return (
        <div className="text-center py-8">
          <p className="text-gray-400">Section not found</p>
        </div>
      );
    }

    const sectionSettings = getSettingsForSection(settings, currentState.sectionId);
    const shouldRender = sectionSettings.length > 0 || 
      currentState.sectionId === 'plex_sync' || 
      currentState.sectionId === 'push_notifications' || 
      currentState.sectionId === 'notification_templates' ||
      currentState.sectionId === 'login_security' ||
      currentState.sectionId === 'cache_management';

    if (!shouldRender) {
      return (
        <div className="text-center py-8">
          <p className="text-gray-400">No settings available for this section</p>
        </div>
      );
    }

    return (
      <div className="space-y-4 -mx-4 px-4 pt-4">
        <SetupReminderBanner sectionId={currentState.sectionId} />
        <SettingsSectionRenderer
          sectionId={currentState.sectionId}
          settings={sectionSettings}
          formData={formData}
          onSettingChange={onSettingChange}
          jackettStatus={jackettStatus}
          putioStatus={putioStatus}
          availabilityStatus={availabilityStatus}
          onTestJackett={onTestJackett}
          onTestPutio={onTestPutio}
          onTestPlex={onTestPlex}
          onTestEmail={onTestEmail}
          onTestSmtpEmail={onTestSmtpEmail}
          onTestResendEmail={onTestResendEmail}
          onClearCache={onClearCache}
          onRefreshPutioStatus={onRefreshPutioStatus}
          onPlexSyncStatusUpdate={onPlexSyncStatusUpdate}
          onNavigateToBlockedMovies={navigateToBlockedMovies}
        />
      </div>
    );
  };

  const renderBlockedMoviesScreen = () => {
    if (blockedMoviesLoading) {
      return (
        <div className="py-8 text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-orange mx-auto"></div>
          <p className="text-gray-400 mt-3">Loading blocked movies...</p>
        </div>
      );
    }

    if (blockedMoviesError) {
      return (
        <div className="py-4">
          <div className="flex items-center space-x-2 text-red-400 bg-red-900/20 border border-red-600/30 rounded-lg p-4">
            <AlertCircle className="h-5 w-5 flex-shrink-0" />
            <span>{blockedMoviesError}</span>
          </div>
        </div>
      );
    }

    if (blockedMovies.length === 0) {
      return (
        <div className="py-8 text-center">
          <Ban className="h-12 w-12 text-gray-600 mx-auto mb-3" />
          <p className="text-gray-400">No blocked movies</p>
          <p className="text-gray-500 text-sm mt-1">Movies you block will appear here</p>
        </div>
      );
    }

    return (
      <div className="space-y-3 py-2">
        <p className="text-gray-400 text-sm px-1">
          {blockedMovies.length} movie{blockedMovies.length === 1 ? '' : 's'} blocked
        </p>
        {blockedMovies.map((movie) => (
          <div
            key={movie.tmdb_id}
            className="flex items-start space-x-3 p-3 bg-white/5 rounded-lg border border-white/10"
          >
            {/* Movie Poster */}
            <div className="flex-shrink-0">
              {movie.poster_path ? (
                <img
                  src={`https://image.tmdb.org/t/p/w92${movie.poster_path}`}
                  alt={movie.title}
                  className="w-12 h-18 object-cover rounded"
                />
              ) : (
                <div className="w-12 h-18 bg-plex-gray rounded flex items-center justify-center">
                  <span className="text-gray-500 text-xs">No Image</span>
                </div>
              )}
            </div>

            {/* Movie Info */}
            <div className="flex-1 min-w-0">
              <h3 className="text-white font-medium text-sm truncate" title={movie.title}>
                {movie.title}
              </h3>
              {movie.release_date && (
                <div className="flex items-center space-x-1 text-gray-500 text-xs mt-0.5">
                  <Calendar className="h-3 w-3" />
                  <span>{new Date(movie.release_date).getFullYear()}</span>
                </div>
              )}
              {movie.reason && (
                <p className="text-red-400/80 text-xs mt-1 line-clamp-1">{movie.reason}</p>
              )}
              <div className="flex items-center space-x-3 text-xs text-gray-500 mt-1">
                <div className="flex items-center space-x-1">
                  <User className="h-3 w-3" />
                  <span>{movie.blocked_by}</span>
                </div>
                <span>{new Date(movie.blocked_at).toLocaleDateString()}</span>
              </div>
            </div>

            {/* Unblock Button */}
            <div className="flex-shrink-0">
              <Button
                onClick={() => handleUnblockMovie(movie.tmdb_id, movie.title)}
                disabled={unblockingIds.has(movie.tmdb_id)}
                variant="danger"
                size="sm"
                className="text-xs px-2 py-1"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const getTitle = () => {
    switch (currentState.screen) {
      case 'categories':
        return 'Settings';
      case 'sections': {
        const category = categories.find(c => c.id === currentState.categoryId);
        return category?.name || 'Settings';
      }
      case 'details': {
        const section = categories
          .flatMap(c => c.sections)
          .find(s => s.id === currentState.sectionId);
        return section?.name || 'Settings';
      }
      case 'blocked_movies':
        return 'Blocked Movies';
      default:
        return 'Settings';
    }
  };

  const canGoBack = navigationStack.length > 1;

  if (!isOpen) {
    return null;
  }

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 transition-opacity duration-300"
        style={{ zIndex: 450, opacity: getBackdropOpacity() }}
        onClick={handleClose}
      />
      
      {/* Drawer at 90% height */}
      <div
        ref={drawerRef}
        className={`fixed left-0 right-0 bg-plex-black rounded-t-3xl overflow-hidden border-t border-white/20 ${
          isDragging ? '' : 'transition-transform duration-300 ease-out'
        }`}
        style={{
          zIndex: 460,
          transform: getDrawerTransform(),
          backgroundColor: '#000000',
          willChange: 'transform',
          top: 'env(safe-area-inset-top)',
          bottom: 0,
          touchAction: 'none',
        }}
        onPointerDown={onPointerDownPanel}
        onPointerMove={onPointerMovePanel}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {/* Header - glass effect that fades in on scroll like DetailsDrawer */}
        <div
          className="absolute top-0 left-0 right-0 z-50 rounded-t-3xl pointer-events-none"
          style={{
            // Banner background fades in: 0% → 60% (same as DetailsDrawer)
            backgroundColor: `rgba(0, 0, 0, ${0.6 * headerOpacity})`,
            backdropFilter: `blur(${24 * headerOpacity}px)`,
            WebkitBackdropFilter: `blur(${24 * headerOpacity}px)`,
            borderBottom: headerOpacity > 0.1 ? `1px solid rgba(255, 255, 255, ${0.1 * headerOpacity})` : 'none',
          }}
        >
          {/* Drag handle indicator - pointer-events-auto for drag-to-close */}
          <div
            className="flex justify-center pt-2 pb-1 pointer-events-auto cursor-grab active:cursor-grabbing"
            data-settings-drawer-handle="true"
          >
            <div className="w-10 h-1 bg-white/40 rounded-full" />
          </div>

          {/* Navigation row */}
          <div className="flex items-center justify-between px-4 pb-3">
            {/* Left: Close/Back button - pointer-events-auto to make clickable */}
            <div className="w-[52px] flex items-center justify-center pointer-events-auto">
              {currentState.screen === 'categories' ? (
                <button
                  onClick={handleClose}
                  className="flex items-center justify-center w-10 h-10 rounded-full text-white hover:text-plex-orange transition-all duration-200 active:scale-95"
                  style={{
                    // Button background fades OUT: 60% → 0% (inverse of banner)
                    backgroundColor: `rgba(0, 0, 0, ${0.6 * (1 - headerOpacity)})`,
                    backdropFilter: `blur(${12 * (1 - headerOpacity)}px)`,
                    WebkitBackdropFilter: `blur(${12 * (1 - headerOpacity)}px)`,
                  }}
                  aria-label="Close drawer"
                >
                  <X className="w-6 h-6" />
                </button>
              ) : canGoBack ? (
                <button
                  onClick={navigateBack}
                  className="flex items-center justify-center w-10 h-10 rounded-full text-white hover:text-plex-orange transition-all duration-200 active:scale-95"
                  style={{
                    // Button background fades OUT: 60% → 0% (inverse of banner)
                    backgroundColor: `rgba(0, 0, 0, ${0.6 * (1 - headerOpacity)})`,
                    backdropFilter: `blur(${12 * (1 - headerOpacity)}px)`,
                    WebkitBackdropFilter: `blur(${12 * (1 - headerOpacity)}px)`,
                  }}
                  aria-label="Go back"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
              ) : <div className="w-10 h-10" />}
            </div>

            {/* Center: Title - always visible since content may not scroll */}
            <div className="flex-1 text-center min-w-0 px-2">
              <h2 className="text-white font-semibold text-base truncate">
                {getTitle()}
              </h2>
            </div>

            {/* Right: Spacer */}
            <div className="w-[52px]"></div>
          </div>
        </div>

        {/* Scrollable content area - starts from top so content scrolls UNDER header for glass effect */}
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: '#000000',
          }}
        >
          {/* Navigation stack with slide animations */}
          <div className="absolute inset-0">
            {navigationStack.map((state, index) => {
              // Always show current screen, and previous during animation
              const isCurrent = index === currentIndex;
              const isPreviousDuringAnimation = animationPhase !== 'idle' && index === prevIndexRef.current;
              const isVisible = isCurrent || isPreviousDuringAnimation;

              if (!isVisible) return null;

              const transform = getScreenTransform(index);

              return (
                <div
                  key={`${state.screen}-${index}-${state.categoryId || ''}-${state.sectionId || ''}`}
                  ref={isCurrent ? scrollContainerRef : undefined}
                  className="absolute inset-0 px-4 pt-[56px] pb-4 transition-transform duration-300 ease-in-out overflow-y-auto"
                  style={{
                    transform: transform || 'translateX(0)',
                    zIndex: isCurrent ? 10 : 5,
                    backgroundColor: 'transparent',
                    WebkitOverflowScrolling: 'touch',
                  }}
                >
                  {state.screen === 'categories' && renderCategoriesScreen()}
                  {state.screen === 'sections' && renderSectionsScreen()}
                  {state.screen === 'details' && renderDetailsScreen()}
                  {state.screen === 'blocked_movies' && renderBlockedMoviesScreen()}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>,
    document.body
  );
};
