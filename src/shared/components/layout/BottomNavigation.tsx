import React, { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSettings } from '../../contexts/SettingsContext';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { navItems, getActiveTab, filterNavItems, navItemTarget } from '../../config/navigation';
import { useRequestsBadgeCount } from '../../hooks/useRequestsBadgeCount';
import { useAuth } from '../../../features/authentication/AuthContext';
import { useScrollDirection } from '../../hooks/useScrollDirection';

export const BottomNavigation: React.FC = React.memo(() => {
  const location = useLocation();
  const { isMobile, isTablet } = useViewportDetection();
  const { isCuratedListsEnabled } = useSettings();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  // Use JavaScript-measured safe area to avoid iOS PWA env() bugs
  const { bottomPaddingStyle } = useSafeAreaInsets();
  const requestsBadgeCount = useRequestsBadgeCount();
  const scrollDirection = useScrollDirection();

  // Memoize active tab calculation based on pathname (must be before early return)
  const activeTab = useMemo(() => getActiveTab(location.pathname), [location.pathname]);

  // Everyone's destinations only. Admin tools (the sidebar's Manage group) live in the
  // profile drawer here: a rarely visited page doesn't earn one of five tabs.
  const visibleNavItems = useMemo(
    () => filterNavItems(navItems, {
      isAdmin,
      hasPlexToken: !!user?.hasPlexToken,
      curatedListsEnabled: isCuratedListsEnabled,
    }).filter(item => item.group === 'main'),
    [isCuratedListsEnabled, isAdmin, user?.hasPlexToken]
  );

  // Check if we're on a details page (movie, TV show, or season)
  const isDetailsPage =
    location.pathname.includes('/movie/') ||
    location.pathname.includes('/tv/');

  // Only show in the phone layout, and not on details pages
  const shouldShow = (isMobile || isTablet) && !isDetailsPage;

  if (!shouldShow) {
    return null;
  }

  return (
    <nav
      className={`fixed bottom-0 left-0 right-0 bg-plex-dark/80 backdrop-blur-md border-t border-white/10 z-[100] transition-transform duration-300 ease-in-out ${
        scrollDirection === 'down' ? 'translate-y-full' : 'translate-y-0'
      }`}
      style={bottomPaddingStyle}
    >
      <div className="flex justify-around items-center h-16">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const target = navItemTarget(item, { isAdmin, requestsBadgeCount });

          const handleClick = (e: React.MouseEvent) => {
            // Only reload if we're on the exact same page as the nav item links to
            if (location.pathname === target) {
              e.preventDefault();
              window.location.reload();
            }
          };

          return (
            <Link
              key={item.id}
              to={target}
              onClick={handleClick}
              className={`flex flex-col items-center justify-center flex-1 h-full min-w-[64px] transition-colors duration-200 ${
                isActive
                  ? 'text-plex-orange'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              <div className="relative">
                <Icon className={`w-6 h-6 ${isActive ? 'drop-shadow-[0_0_8px_rgba(229,160,13,0.5)]' : ''}`} />
                {item.id === 'requests' && requestsBadgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-green-500 text-white text-[10px] font-bold flex items-center justify-center shadow-lg shadow-black/40 ring-1 ring-black/30">
                    {requestsBadgeCount}
                  </span>
                )}
              </div>
              <span className={`text-xs mt-1 font-medium ${isActive ? 'text-plex-orange' : ''}`}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
});

BottomNavigation.displayName = 'BottomNavigation';

export default BottomNavigation;
