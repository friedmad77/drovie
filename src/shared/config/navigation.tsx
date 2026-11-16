import React from 'react';
import { Home, Settings, Users, HardDrive, History } from '../components/ui/icons';

// Collections Bookmark icon for Lists tab
export const CollectionsBookmark: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor">
    <path d="M322.31-320h455.38q4.62 0 8.46-3.85 3.85-3.84 3.85-8.46v-455.38q0-4.62-3.85-8.46-3.84-3.85-8.46-3.85H710v262.31l-90-53.85-90 53.85V-800H322.31q-4.62 0-8.46 3.85-3.85 3.84-3.85 8.46v455.38q0 4.62 3.85 8.46 3.84 3.85 8.46 3.85Zm0 60Q292-260 271-281q-21-21-21-51.31v-455.38Q250-818 271-839q21-21 51.31-21h455.38Q808-860 829-839q21 21 21 51.31v455.38Q850-302 829-281q-21 21-51.31 21H322.31Zm-140 140Q152-120 131-141q-21-21-21-51.31v-515.38h60v515.38q0 4.62 3.85 8.46 3.84 3.85 8.46 3.85h515.38v60H182.31ZM530-800h180-180Zm-207.69 0H310h480-467.69Z"/>
  </svg>
);

// Bookmarks icon for Watchlist tab
export const Bookmarks: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor">
    <path d="M180-100v-530.77q0-29.92 21.19-51.11 21.2-21.2 51.12-21.2h301.15q29.92 0 51.12 21.2 21.19 21.19 21.19 51.11V-100L403.08-213.08 180-100Zm60-92.54 163.08-86.38 162.69 86.38v-438.23q0-5.38-3.46-8.85-3.46-3.46-8.85-3.46H252.31q-5.39 0-8.85 3.46-3.46 3.47-3.46 8.85v438.23Zm480-58.61v-536.54q0-5.39-3.46-8.85t-8.85-3.46H295.77v-60h411.92q29.92 0 51.12 21.19Q780-817.61 780-787.69v536.54h-60ZM240-643.08h325.77H240Z"/>
  </svg>
);

// Compass icon for Discover tab
export const Compass: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor">
    <path d="m260-260 300-140 140-300-300 140-140 300Zm220-180q-17 0-28.5-11.5T440-480q0-17 11.5-28.5T480-520q17 0 28.5 11.5T520-480q0 17-11.5 28.5T480-440Zm0 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/>
  </svg>
);

export type NavItemId =
  | 'home'
  | 'discover'
  | 'requests'
  | 'watchlist'
  | 'lists'
  | 'users'
  | 'storage'
  | 'settings';

/**
 * `main` items are everyone's destinations: the desktop sidebar's top block and the
 * phone/tablet bottom bar. `manage` items are admin tools: a labelled group in the
 * sidebar, and the profile drawer on phone/tablet (a rare destination doesn't earn a tab).
 */
export type NavGroup = 'main' | 'manage';

export interface NavItem {
  id: NavItemId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  path: string;
  group: NavGroup;
  adminOnly?: boolean;
  requiresPlexToken?: boolean;
}

export const NAV_GROUP_LABELS: Record<NavGroup, string | null> = {
  main: null,
  manage: 'Manage',
};

export const navItems: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home, path: '/', group: 'main' },
  { id: 'discover', label: 'Discover', icon: Compass, path: '/discover', group: 'main' },
  { id: 'requests', label: 'Requests', icon: History, path: '/requests', group: 'main' },
  { id: 'watchlist', label: 'Watchlist', icon: Bookmarks, path: '/watchlist', group: 'main', requiresPlexToken: true },
  { id: 'lists', label: 'Collections', icon: CollectionsBookmark, path: '/list', group: 'main' },
  { id: 'users', label: 'Users', icon: Users, path: '/user-admin', group: 'manage', adminOnly: true },
  { id: 'storage', label: 'Storage', icon: HardDrive, path: '/storage', group: 'manage', adminOnly: true },
  { id: 'settings', label: 'Settings', icon: Settings, path: '/settings', group: 'manage', adminOnly: true },
];

/** The items a user may see, before any group filtering. */
export const filterNavItems = (
  items: NavItem[],
  opts: { isAdmin: boolean; hasPlexToken: boolean; curatedListsEnabled: boolean },
): NavItem[] =>
  items.filter(item => {
    if (item.id === 'lists' && !opts.curatedListsEnabled) return false;
    if (item.adminOnly && !opts.isAdmin) return false;
    if (item.requiresPlexToken && !opts.hasPlexToken) return false;
    return true;
  });

/**
 * Determines the active navigation tab based on the current pathname
 */
export const getActiveTab = (pathname: string): NavItemId | null => {
  if (pathname === '/') return 'home';
  if (pathname.startsWith('/discover')) return 'discover';
  if (pathname.startsWith('/requests') || pathname.startsWith('/request-history') || pathname.startsWith('/bulk-search')) return 'requests';
  if (pathname.startsWith('/list')) return 'lists';
  if (pathname.startsWith('/watchlist')) return 'watchlist';
  if (pathname.startsWith('/user-admin') || pathname.startsWith('/admin/users')) return 'users';
  if (pathname.startsWith('/storage') || pathname.startsWith('/nas-storage')) return 'storage';
  if (pathname.startsWith('/settings')) return 'settings';
  return null;
};

/**
 * Where a nav item takes you. Usually its own path, but an admin's Requests item opens the
 * Queue tab while its badge is showing, since the badge counts work waiting there (approvals
 * and downloads). Everyone else's badge counts new arrivals in Mine, which is already the
 * default tab.
 */
export const navItemTarget = (
  item: NavItem,
  { isAdmin, requestsBadgeCount }: { isAdmin: boolean; requestsBadgeCount: number },
): string => {
  if (item.id === 'requests' && isAdmin && requestsBadgeCount > 0) return '/requests/queue';
  return item.path;
};
