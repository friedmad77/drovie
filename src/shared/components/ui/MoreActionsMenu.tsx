import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Ban, CheckCircle, XCircle, RefreshCw, X, Trash2, FindReplace, Film } from './icons';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';

interface MoreActionsMenuProps {
  isAdmin: boolean;
  movieId: string;
  movieTitle: string;
  isBlocked?: boolean;
  hasRequest?: boolean;
  requestId?: number;
  isAvailable?: boolean;
  canCancelDownload?: boolean;
  isCancelingDownload?: boolean;
  onBlockMovie?: () => void;
  onUnblockMovie?: () => void;
  onRejectRequest?: () => void;
  onMarkUnavailable?: () => void;
  onRefreshPlexAvailability?: () => Promise<void>;
  isRefreshingPlex?: boolean;
  // Deletion actions
  plexRatingKey?: string;
  mediaType?: 'movie' | 'tv';
  onDeleteFromPlex?: () => void;
  // Torrent search
  isTorrentSearchEnabled?: boolean;
  onTorrentSearch?: () => void;
  onCancelDownload?: () => void;
  // Screener quality flag
  isScreener?: boolean;
  isTogglingScreener?: boolean;
  onToggleScreener?: (next: boolean) => void;
}

interface MenuAction {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

export const MoreActionsMenu: React.FC<MoreActionsMenuProps> = ({
  isAdmin,
  isBlocked = false,
  isAvailable = false,
  hasRequest = false,
  canCancelDownload = false,
  isCancelingDownload = false,
  onBlockMovie,
  onUnblockMovie,
  onRejectRequest,
  onMarkUnavailable,
  onRefreshPlexAvailability,
  isRefreshingPlex = false,
  plexRatingKey,
  onDeleteFromPlex,
  isTorrentSearchEnabled = false,
  onTorrentSearch,
  onCancelDownload,
  isScreener = false,
  isTogglingScreener = false,
  onToggleScreener
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isDrawerAnimating, setIsDrawerAnimating] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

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

  // Viewport detection for mobile drawer vs desktop dropdown
  const { isMobile, isTablet } = useViewportDetection();
  const { bottomHeightStyle } = useSafeAreaInsets();
  const useBottomDrawer = isMobile || isTablet;

  // Handle drawer open with animation
  const openDrawer = () => {
    setIsOpen(true);
    // Capture height for drag-close animation
    requestAnimationFrame(() => {
      const h = menuRef.current?.getBoundingClientRect().height;
      drawerHeightRef.current = h || 300;
    });
    // Trigger animation after mount
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIsDrawerAnimating(true);
      });
    });
  };

  // Handle drawer close with animation
  const closeDrawer = useCallback(() => {
    setIsDrawerAnimating(false);
    // Wait for animation to complete before unmounting
    setTimeout(() => {
      setIsOpen(false);
    }, 300);
  }, []);

  // Determine if drag should start - only from handle area
  const shouldStartDrag = (target: EventTarget | null) => {
    if (!isTouchDevice) return false;
    const el = target as HTMLElement | null;
    const startedOnHandle = Boolean(el?.closest?.('[data-more-actions-handle="true"]'));
    return startedOnHandle;
  };

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (!isDrawerAnimating) return;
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
  }, [isDrawerAnimating]);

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

    const h = drawerHeightRef.current || 300;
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
      closeDrawer();
    }
  }, [dragOffsetY, closeDrawer, isDragging]);

  // Calculate drawer transform
  const getDrawerTransform = () => {
    if (!isDrawerAnimating) return 'translateY(100%)';
    if (isDragging) return `translateY(${Math.max(0, dragOffsetY)}px)`;
    return 'translateY(0)';
  };

  // Calculate backdrop opacity
  const getBackdropOpacity = () => {
    if (!isDrawerAnimating) return 0;
    if (!isDragging) return 1;
    const h = drawerHeightRef.current || 300;
    const progress = Math.min(dragOffsetY / (h * 0.5), 1);
    return 1 - progress;
  };

  // Close menu when clicking outside or scrolling
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        if (useBottomDrawer) {
          closeDrawer();
        } else {
          setIsOpen(false);
        }
      }
    };

    const handlePageScroll = () => {
      if (useBottomDrawer) {
        closeDrawer();
      } else {
        setIsOpen(false); // Close menu on page scroll for better UX
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      // Only close on scroll for desktop dropdown, not for mobile drawer
      if (!useBottomDrawer) {
        window.addEventListener('scroll', handlePageScroll, true);
      }
      window.addEventListener('resize', handlePageScroll);

      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
        window.removeEventListener('scroll', handlePageScroll, true);
        window.removeEventListener('resize', handlePageScroll);
      };
    }
  }, [isOpen, useBottomDrawer]);

  // Only show menu for admins
  if (!isAdmin) {
    return null;
  }

  // Build menu actions based on current state
  const actions: MenuAction[] = [];

  // Torrent Search (only when enabled)
  if (isTorrentSearchEnabled && onTorrentSearch) {
    actions.push({
      label: 'Torrent Search',
      icon: FindReplace,
      onClick: () => {
        onTorrentSearch();
        setIsOpen(false);
      }
    });
  }

  // Toggle Screener quality flag (only when there's an active request)
  if (hasRequest && onToggleScreener) {
    actions.push({
      label: isTogglingScreener
        ? 'Updating Screener...'
        : (isScreener ? 'Remove Screener Flag' : 'Mark as Screener'),
      icon: Film,
      onClick: () => {
        onToggleScreener(!isScreener);
        setIsOpen(false);
      },
      disabled: isTogglingScreener
    });
  }

  // Cancel Download (only when downloading)
  if (canCancelDownload && onCancelDownload) {
    actions.push({
      label: isCancelingDownload ? 'Canceling Download...' : 'Cancel Download',
      icon: X,
      onClick: () => {
        onCancelDownload();
        setIsOpen(false);
      },
      destructive: true,
      disabled: isCancelingDownload
    });
  }

  // Block/Unblock Movie
  if (isBlocked) {
    actions.push({
      label: 'Unblock Movie',
      icon: CheckCircle,
      onClick: () => {
        onUnblockMovie?.();
        setIsOpen(false);
      }
    });
  } else {
    actions.push({
      label: 'Block Movie',
      icon: Ban,
      onClick: () => {
        onBlockMovie?.();
        setIsOpen(false);
      },
      destructive: true
    });
  }

  // Reject Request (only show if there's an active request)
  if (hasRequest && onRejectRequest) {
    actions.push({
      label: 'Reject Request',
      icon: X,
      onClick: () => {
        onRejectRequest();
        setIsOpen(false);
      },
      destructive: true
    });
  }


  // Mark Unavailable (only show when movie is available, to correct false positives)
  if (isAvailable) {
    actions.push({
      label: 'Mark Unavailable',
      icon: XCircle,
      onClick: () => {
        onMarkUnavailable?.();
        setIsOpen(false);
      },
      destructive: true
    });
  }

  // Refresh Plex Availability (available on all movies)
  if (onRefreshPlexAvailability) {
    actions.push({
      label: isRefreshingPlex ? 'Checking Plex...' : 'Refresh Plex',
      icon: RefreshCw,
      onClick: async () => {
        await onRefreshPlexAvailability();
        setIsOpen(false);
      },
      disabled: isRefreshingPlex
    });
  }

  // Delete from Plex (only when available on Plex and has a rating key)
  if (isAvailable && plexRatingKey && onDeleteFromPlex) {
    actions.push({
      label: 'Delete from Plex',
      icon: Trash2,
      onClick: () => {
        onDeleteFromPlex();
        setIsOpen(false);
      },
      destructive: true
    });
  }

  // Don't render if no actions available
  if (actions.length === 0) {
    return null;
  }

  const calculateMenuPosition = () => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setMenuPosition({
        top: rect.bottom + 8,
        left: rect.right - 192 // 192px is w-48 (12rem)
      });
    }
  };

  const toggleMenu = () => {
    if (useBottomDrawer) {
      if (isOpen) {
        closeDrawer();
      } else {
        openDrawer();
      }
    } else {
      if (!isOpen) {
        calculateMenuPosition();
      }
      setIsOpen(!isOpen);
    }
  };

  // Handle action click with proper close behavior
  const handleActionClick = (action: MenuAction) => {
    action.onClick();
    if (useBottomDrawer) {
      closeDrawer();
    }
  };

  return (
    <div className="relative">
      {/* More Actions Button - Mobile/Tablet: Circle with label */}
      <div className="flex flex-col items-center lg:hidden">
        <button
          ref={buttonRef}
          onClick={toggleMenu}
          className="flex items-center justify-center w-10 h-10 bg-white/10 backdrop-blur-xl rounded-full hover:bg-white/20 shadow-lg text-white transition-all duration-200 border border-white/20"
          aria-label="More actions"
        >
          <div className="flex flex-col items-center justify-center space-y-0.5 h-5 w-5">
            <div className="w-1 h-1 bg-current rounded-full"></div>
            <div className="w-1 h-1 bg-current rounded-full"></div>
            <div className="w-1 h-1 bg-current rounded-full"></div>
          </div>
        </button>
        <span className="text-xs text-gray-400 mt-2 text-center w-14 min-h-[2lh]">More</span>
      </div>

      {/* More Actions Button - Desktop: Regular icon button with horizontal dots */}
      <button
        ref={buttonRef}
        onClick={toggleMenu}
        className="hidden lg:flex p-2 text-white hover:text-gray-300 hover:bg-white/10 rounded-md transition-colors"
        aria-label="More actions"
      >
        <div className="flex items-center justify-center space-x-0.5 h-5 w-5">
          <div className="w-1 h-1 bg-current rounded-full"></div>
          <div className="w-1 h-1 bg-current rounded-full"></div>
          <div className="w-1 h-1 bg-current rounded-full"></div>
        </div>
      </button>

      {/* Mobile/Tablet: Bottom Drawer */}
      {isOpen && useBottomDrawer && createPortal(
        <div className="fixed inset-0 z-[9999]">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/60 transition-opacity duration-300"
            style={{ opacity: getBackdropOpacity() }}
            onClick={closeDrawer}
          />
          {/* Drawer */}
          <div
            ref={menuRef}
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
              data-more-actions-handle="true"
              style={{ touchAction: 'none' }}
            >
              <div className="flex justify-center pt-3 pb-2">
                <div className="w-10 h-1 bg-gray-600 rounded-full" />
              </div>
            </div>
            {/* Actions */}
            <div className="px-4 pb-8 pt-2">
              {actions.map((action, index) => (
                <button
                  key={index}
                  onClick={() => handleActionClick(action)}
                  disabled={action.disabled}
                  className={`
                    w-full px-4 py-4 flex items-center space-x-4 text-left text-base rounded-xl mb-2
                    transition-colors
                    ${action.destructive
                      ? 'text-red-300 bg-red-900/20 hover:bg-red-900/40'
                      : 'text-gray-200 bg-white/5 hover:bg-white/10'
                    }
                    ${action.disabled
                      ? 'opacity-50 cursor-not-allowed'
                      : ''
                    }
                  `}
                >
                  <action.icon className="w-5 h-5 flex-shrink-0" />
                  <span>{action.label}</span>
                </button>
              ))}
            </div>
            {/* Safe area padding - uses JS-measured value to avoid iOS PWA bugs */}
            <div style={bottomHeightStyle} />
          </div>
        </div>,
        document.body
      )}

      {/* Desktop: Floating Dropdown Menu */}
      {isOpen && !useBottomDrawer && createPortal(
        <div
          ref={menuRef}
          className="fixed w-48 bg-black/40 backdrop-blur-xl border border-white/20 rounded-lg shadow-xl z-[9999]"
          style={{
            top: menuPosition.top,
            left: menuPosition.left
          }}
        >
          <div className="py-2">
            {actions.map((action, index) => (
              <button
                key={index}
                onClick={action.onClick}
                disabled={action.disabled}
                className={`
                  w-full px-4 py-3 flex items-center space-x-3 text-left text-sm
                  transition-colors
                  ${action.destructive
                    ? 'text-red-300 hover:bg-red-900/30 hover:text-red-200'
                    : 'text-gray-300 hover:bg-gray-700 hover:text-white'
                  }
                  ${action.disabled
                    ? 'opacity-50 cursor-not-allowed'
                    : ''
                  }
                `}
              >
                <action.icon className="w-4 h-4 flex-shrink-0" />
                <span>{action.label}</span>
              </button>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};