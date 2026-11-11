import React, { useEffect, useRef, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSettings } from '../../contexts/SettingsContext';
import { useSideNavigation } from '../../contexts/SideNavigationContext';
import { useAuth } from '../../../features/authentication/AuthContext';
import { navItems, getActiveTab } from '../../config/navigation';
import { useReadyForDownloadBadgeCount } from '../../hooks/useReadyForDownloadBadgeCount';
import { SettingsMenuStack } from '../../../features/settings/components/SettingsMenuStack';
import { api } from '../../utils/api';
import { Setting } from '../../types/settings';
import { ChevronRight, ChevronDown } from '../../components/ui/icons';
import { useSetupReminders } from '../../hooks/useSetupReminders';
import { ReminderDot } from '../ui/ReminderDot';

export const SideNavigation: React.FC = React.memo(() => {
  const location = useLocation();
  const { isDesktop } = useViewportDetection();
  const { isCuratedListsEnabled } = useSettings();
  const { isExpanded, isHoverExpanded, setIsHoverExpanded } = useSideNavigation();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const readyForDownloadCount = useReadyForDownloadBadgeCount();
  const { reminders } = useSetupReminders(isAdmin);
  const hoverTimeoutRef = useRef<number | null>(null);
  const [settings, setSettings] = useState<Setting[]>([]);
  const [settingsExpanded, setSettingsExpanded] = useState(false);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
      }
    };
  }, []);

  // Memoize active tab calculation based on pathname (must be before early return)
  const activeTab = useMemo(() => getActiveTab(location.pathname), [location.pathname]);

  // Check if we're on settings page
  const isSettingsPage = location.pathname.startsWith('/settings');

  // Load settings for settings navigation when expanded or on settings page
  useEffect(() => {
    if (isAdmin && (settingsExpanded || isSettingsPage)) {
      api.getSettings().then((data) => {
        setSettings(data as Setting[]);
      }).catch(console.error);
    }
  }, [isAdmin, settingsExpanded, isSettingsPage]);

  // Auto-expand settings menu only on initial navigation to settings page
  // (not when collapsing manually while on settings page)
  const hasManuallyCollapsed = useRef(false);

  useEffect(() => {
    if (isSettingsPage && !settingsExpanded && !hasManuallyCollapsed.current) {
      setSettingsExpanded(true);
    }
    // Reset the manual collapse flag when leaving settings pages
    if (!isSettingsPage) {
      hasManuallyCollapsed.current = false;
    }
  }, [isSettingsPage, settingsExpanded]);

  // Memoize filtered navItems based on settings and permissions (must be before early return)
  const visibleNavItems = useMemo(() => {
    return navItems.filter(item => {
      // Hide curated lists if disabled
      if (item.id === 'lists' && !isCuratedListsEnabled) return false;
      // Hide admin-only items for non-admin users
      if (item.adminOnly && !isAdmin) return false;
      // Hide items requiring Plex token when user doesn't have one
      if (item.requiresPlexToken && !user?.hasPlexToken) return false;
      return true;
    });
  }, [isCuratedListsEnabled, isAdmin, user?.hasPlexToken]);

  // Only show on desktop (>= 1024px)
  if (!isDesktop) {
    return null;
  }

  // Determine if sidebar should appear expanded (persistent or hover)
  const isActuallyExpanded = isExpanded || isHoverExpanded;

  // Handle mouse enter with 400ms delay
  const handleMouseEnter = () => {
    // Clear any existing timeout
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
    }

    // Only expand on hover if currently collapsed
    if (!isExpanded) {
      hoverTimeoutRef.current = window.setTimeout(() => {
        setIsHoverExpanded(true);
      }, 800); // 800ms delay before expanding
    }
  };

  // Handle mouse leave - collapse immediately
  const handleMouseLeave = () => {
    // Clear the timeout if user leaves before 1 second
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }

    // Collapse hover expansion immediately
    setIsHoverExpanded(false);
  };

  // Handle settings toggle
  const handleSettingsToggle = () => {
    setSettingsExpanded(prev => {
      // Track if user manually collapses while on settings page
      if (prev && isSettingsPage) {
        hasManuallyCollapsed.current = true;
      }
      return !prev;
    });
  };

  return (
    <nav
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`fixed left-0 top-0 h-full z-[150] transition-all duration-300 ease-in-out bg-plex-dark/80 supports-[backdrop-filter]:bg-plex-dark/60 backdrop-blur-xl border-r border-white/10 shadow-lg shadow-black/20 flex flex-col ${
        isActuallyExpanded ? 'w-64' : 'w-[72px]'
      }`}
      style={{ paddingTop: 'var(--app-header-offset)' }} // banner+header chrome
    >
      {/* Navigation Items - Always visible at top */}
      <div className="flex-shrink-0 pt-4 relative z-10">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const isSettingsItem = item.id === 'settings';

          return (
            <Link
              key={item.id}
              to={isSettingsItem ? '#' : item.path}
              onClick={(e) => {
                // For settings on desktop, don't navigate - just toggle expansion
                if (isSettingsItem) {
                  e.preventDefault();
                  handleSettingsToggle();
                  return;
                }
                // Auto-collapse settings menu when clicking other nav items
                if (settingsExpanded) {
                  hasManuallyCollapsed.current = true;
                  setSettingsExpanded(false);
                }
                // Only reload if we're on the exact same page as the nav item links to
                if (location.pathname === item.path) {
                  e.preventDefault();
                  window.location.reload();
                }
              }}
              className={`relative flex items-center py-3 mb-1 transition-all duration-200 group mx-2 px-4 ${
                isActive && !isSettingsItem
                  ? 'text-plex-orange'
                  : isSettingsItem && isSettingsPage && !settingsExpanded
                  ? 'text-plex-orange'
                  : isSettingsItem && settingsExpanded
                  ? 'text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              {/* Vertical line indicator for active item - offset by mx-2 margin, +1px inset */}
              {isActive && !isSettingsItem && (
                <div className="absolute -left-[7px] top-0 bottom-0 w-1 bg-plex-orange rounded-r" />
              )}
              {/* Vertical line indicator for settings when collapsed but on settings page */}
              {isSettingsItem && isSettingsPage && !settingsExpanded && (
                <div className="absolute -left-[7px] top-0 bottom-0 w-1 bg-plex-orange rounded-r" />
              )}
              <div className="relative flex-shrink-0 flex flex-col items-center">
                <Icon
                  className={`w-6 h-6 transition-all duration-200 relative z-10 ${
                    (isActive && !isSettingsItem) || (isSettingsItem && isSettingsPage && !settingsExpanded)
                      ? 'drop-shadow-[0_0_8px_rgba(229,160,13,0.5)]'
                      : ''
                  }`}
                />
                {/* Downward chevron below gear icon when settings expanded and sidebar collapsed */}
                {isSettingsItem && settingsExpanded && !isActuallyExpanded && (
                  <ChevronDown className="h-3 w-3 text-white -mt-0.5" />
                )}
                {isSettingsItem && reminders.length > 0 && (
                  <ReminderDot label="A setup step was skipped" className="absolute -top-0.5 -right-0.5 z-20" />
                )}
                {item.id === 'home' && readyForDownloadCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-green-500 text-white text-[10px] font-bold flex items-center justify-center shadow-lg shadow-black/40 ring-1 ring-black/30">
                    {readyForDownloadCount}
                  </span>
                )}
              </div>
              <div className={`flex items-center justify-between flex-1 min-w-0 transition-opacity duration-300 ${
                isActuallyExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}>
                <span
                  className={`ml-3 font-medium relative z-10 whitespace-nowrap ${
                    (isActive && !isSettingsItem) || (isSettingsItem && isSettingsPage && !settingsExpanded)
                      ? 'text-plex-orange'
                      : ''
                  }`}
                >
                  {item.label}
                </span>
                {isSettingsItem && (
                  settingsExpanded ? (
                    <ChevronDown className="h-4 w-4 text-white transition-transform duration-200 flex-shrink-0" />
                  ) : (
                    <ChevronRight className={`h-4 w-4 transition-transform duration-200 flex-shrink-0 ${
                      isSettingsPage ? 'text-plex-orange' : 'text-gray-400'
                    }`} />
                  )
                )}
              </div>
            </Link>
          );
        })}
      </div>

      {/* Settings Menu Area - Below nav items, fills remaining space */}
      {settingsExpanded && (
        <div className="flex-1 overflow-hidden mt-2">
          <SettingsMenuStack
            settings={settings}
            isExpanded={true}
            sidebarCollapsed={!isActuallyExpanded}
            onClose={() => setSettingsExpanded(false)}
          />
        </div>
      )}
    </nav>
  );
});

SideNavigation.displayName = 'SideNavigation';

export default SideNavigation;
