import React, { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useViewportDetection } from '../../hooks/useViewportDetection';
import { useSettings } from '../../contexts/SettingsContext';
import { useSideNavigation } from '../../contexts/SideNavigationContext';
import { useAuth } from '../../../features/authentication/AuthContext';
import { navItems, getActiveTab, filterNavItems, navItemTarget, NAV_GROUP_LABELS, NavItem } from '../../config/navigation';
import { useRequestsBadgeCount } from '../../hooks/useRequestsBadgeCount';
import { useSetupReminders } from '../../hooks/useSetupReminders';
import { ReminderDot } from '../ui/ReminderDot';
import { Server } from '../ui/icons';
import { usePlexServerName } from '../../hooks/usePlexServerName';
import { useHealthChecks } from '../../hooks/useHealthChecks';
import { useUpdateNotice } from '../../hooks/useUpdateNotice';
import {
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  SIDEBAR_WIDTH_STEP,
  sidebarDragResult,
} from '../../utils/sidebarWidth';

/**
 * The heading to draw above `items[index]`: undefined when it continues the previous item's
 * group, otherwise that group's label (null for an unlabelled group, drawn as a hairline).
 * The first group gets no heading at all.
 */
const groupHeadingFor = (items: NavItem[], index: number): string | null | undefined => {
  if (index === 0 || items[index - 1].group === items[index].group) return undefined;
  return NAV_GROUP_LABELS[items[index].group];
};

/**
 * The label shown beside a nav item while the sidebar is collapsed to icons. It appears only
 * while that item (the nearest `group`) is hovered or keyboard-focused. Hidden from assistive
 * tech because the item's own label is still in the accessibility tree.
 */
const NavTooltip: React.FC<{ label: string }> = ({ label }) => (
  <span
    aria-hidden
    data-testid="nav-tooltip"
    className="pointer-events-none absolute left-full top-1/2 z-[160] ml-3 -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-gray-900/95 px-2.5 py-1 text-xs font-medium text-white shadow-lg shadow-black/40 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-hover:delay-150 group-focus-visible:opacity-100"
  >
    {label}
  </span>
);

export const SideNavigation: React.FC = React.memo(() => {
  const location = useLocation();
  const { isDesktop } = useViewportDetection();
  const { isCuratedListsEnabled } = useSettings();
  const {
    isExpanded,
    setIsExpanded,
    expandedWidth,
    setExpandedWidth,
    isResizing,
    setIsResizing,
  } = useSideNavigation();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const requestsBadgeCount = useRequestsBadgeCount();
  const { reminders } = useSetupReminders(isAdmin);
  const plexServerName = usePlexServerName();
  const { report: health, problemCount } = useHealthChecks(isAdmin);
  const update = useUpdateNotice(isAdmin);

  // Memoize active tab calculation based on pathname (must be before early return)
  const activeTab = useMemo(() => getActiveTab(location.pathname), [location.pathname]);

  // Memoize filtered navItems based on settings and permissions (must be before early return)
  const visibleNavItems = useMemo(
    () => filterNavItems(navItems, {
      isAdmin,
      hasPlexToken: !!user?.hasPlexToken,
      curatedListsEnabled: isCuratedListsEnabled,
    }),
    [isCuratedListsEnabled, isAdmin, user?.hasPlexToken]
  );

  // Only show on desktop (>= LAYOUT_BREAKPOINT)
  if (!isDesktop) {
    return null;
  }

  // The sidebar only opens through the header toggle. Hovering it never expands it: collapsed to
  // icons, each item shows its label in a tooltip while that item is hovered or focused.
  const isActuallyExpanded = isExpanded;

  // Drag the right edge to resize. Pointer capture keeps the drag on the handle even when the
  // pointer leaves it. Dragged well past the
  // minimum, the sidebar collapses to icons and keeps its width for when it reopens.
  const handleResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setIsResizing(true);
    // A resize cursor everywhere and no text selection while dragging, and no width
    // transitions anywhere, so the page follows the pointer exactly.
    document.body.classList.add('sidebar-resizing');
    let collapse = false;
    const startWidth = expandedWidth;

    const onMove = (e: PointerEvent) => {
      const result = sidebarDragResult(e.clientX);
      collapse = result.collapse;
      if (!result.collapse) setExpandedWidth(result.width);
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      document.body.classList.remove('sidebar-resizing');
      setIsResizing(false);
      if (collapse) {
        // Reopening brings back the width it had before this drag, not the minimum it passed.
        setExpandedWidth(startWidth);
        setIsExpanded(false);
      }
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  const handleResizeKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const delta =
      event.key === 'ArrowLeft' ? -SIDEBAR_WIDTH_STEP : event.key === 'ArrowRight' ? SIDEBAR_WIDTH_STEP : 0;
    if (delta === 0) return;
    event.preventDefault();
    setExpandedWidth(expandedWidth + delta);
  };

  return (
    <nav
      className={`fixed left-0 top-0 h-full z-[150] ${
        isResizing ? '' : 'transition-all duration-300 ease-in-out'
      } bg-plex-dark/80 supports-[backdrop-filter]:bg-plex-dark/60 backdrop-blur-xl border-r border-white/10 shadow-lg shadow-black/20 flex flex-col`}
      style={{
        paddingTop: 'var(--app-header-offset)', // banner+header chrome
        width: isActuallyExpanded ? expandedWidth : 72,
      }}
    >
      {/* The right border is a resize handle while the sidebar is pinned open: drag it, or focus
          it and use the arrow keys. Double-click resets the default width. */}
      {isExpanded && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={SIDEBAR_WIDTH_MIN}
          aria-valuemax={SIDEBAR_WIDTH_MAX}
          aria-valuenow={expandedWidth}
          tabIndex={0}
          title="Drag to resize. Double-click to reset."
          onPointerDown={handleResizeStart}
          onKeyDown={handleResizeKey}
          onDoubleClick={() => setExpandedWidth(SIDEBAR_WIDTH_DEFAULT)}
          className="group absolute inset-y-0 -right-1.5 z-20 w-3 cursor-col-resize touch-none outline-none"
        >
          <div
            aria-hidden
            className={`absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-plex-orange/70 transition-opacity duration-150 ${
              isResizing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            }`}
          />
        </div>
      )}
      {/* Navigation Items - Always visible at top */}
      <div className="flex-shrink-0 pt-4 relative z-10">
        {visibleNavItems.map((item, index) => {
          const Icon = item.icon;
          const groupLabel = groupHeadingFor(visibleNavItems, index);
          const isActive = activeTab === item.id;
          const isSettingsItem = item.id === 'settings';
          const target = navItemTarget(item, { isAdmin, requestsBadgeCount });

          return (
            <React.Fragment key={item.id}>
            {groupLabel !== undefined && (
              // Collapsed to icons there's no room for the label: a hairline keeps the group visible.
              <div className="mx-2 px-4 pt-4 pb-1" data-testid={`nav-group-${item.group}`}>
                {isActuallyExpanded && groupLabel ? (
                  <p className="text-[11px] uppercase tracking-wide text-gray-500 whitespace-nowrap">{groupLabel}</p>
                ) : (
                  <div aria-hidden className="h-px bg-white/10" />
                )}
              </div>
            )}
            <Link
              to={target}
              onClick={(e) => {
                // Only reload if we're on the exact same page as the nav item links to
                if (location.pathname === target) {
                  e.preventDefault();
                  window.location.reload();
                }
              }}
              className={`relative flex items-center py-3 mb-1 transition-all duration-200 group mx-2 px-4 ${
                isActive
                  ? 'text-plex-orange'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              {isActive && (
                <div className="absolute -left-[7px] top-0 bottom-0 w-1 bg-plex-orange rounded-r" />
              )}
              <div className="relative flex-shrink-0 flex flex-col items-center">
                <Icon
                  className={`w-6 h-6 transition-all duration-200 relative z-10 ${
                    isActive
                      ? 'drop-shadow-[0_0_8px_rgba(229,160,13,0.5)]'
                      : ''
                  }`}
                />
                {isSettingsItem && reminders.length > 0 && (
                  <ReminderDot label="Needs setup" className="absolute -top-0.5 -right-0.5 z-20" />
                )}
                {item.id === 'requests' && requestsBadgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-green-500 text-white text-[10px] font-bold flex items-center justify-center shadow-lg shadow-black/40 ring-1 ring-black/30">
                    {requestsBadgeCount}
                  </span>
                )}
              </div>
              <div className={`flex items-center justify-between flex-1 min-w-0 transition-opacity duration-300 ${
                isActuallyExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}>
                <span
                  className={`ml-3 text-sm font-medium relative z-10 whitespace-nowrap ${
                    isActive
                      ? 'text-plex-orange'
                      : ''
                  }`}
                >
                  {item.label}
                </span>
              </div>
              {!isActuallyExpanded && <NavTooltip label={item.label} />}
            </Link>
            </React.Fragment>
          );
        })}
      </div>

      {/* The Drovie server's status, pinned to the bottom. Drovie has no name of its own, so the
          row is captioned "Drovie server" and shows the name of the Plex server it is connected
          to (PLX-380). Collapsed to icons it is just the server icon; the name is in its tooltip
          and accessible label. For admins
          the dot is overall server health and the row opens Settings › System › Status
          (PLX-323); everyone else sees the plain connected server. A newer Drovie adds an
          orange dot on the icon and "Update available" under the name (PLX-376). */}
      {plexServerName && (() => {
        const hasProblems = isAdmin && problemCount > 0;
        const healthLabel = !isAdmin || !health?.checkedAt
          ? null
          : hasProblems
            ? (problemCount === 1 ? '1 problem' : `${problemCount} problems`)
            : 'All good';
        const rowClass = `group relative flex items-center mx-2 px-4 ${
          isAdmin ? 'rounded-lg py-1 hover:bg-white/5 hover:text-white' : ''
        } text-gray-400`;
        const content = (
          <>
            <div className="relative flex-shrink-0">
              <Server className="w-6 h-6" aria-hidden />
              {update.available && (
                <span
                  aria-hidden
                  data-testid="sidebar-update-dot"
                  className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-plex-orange ring-2 ring-plex-dark"
                />
              )}
              <span
                aria-hidden
                data-testid="sidebar-plex-server-dot"
                className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-plex-dark ${
                  hasProblems ? 'bg-red-500' : 'bg-green-500'
                }`}
              />
            </div>
            <div
              className={`ml-3 min-w-0 flex-1 transition-opacity duration-300 ${
                isActuallyExpanded ? 'opacity-100' : 'opacity-0'
              }`}
            >
              <p className="text-[11px] uppercase tracking-wide text-gray-500 leading-tight whitespace-nowrap">
                Drovie server
                {healthLabel && (
                  <span className={`normal-case tracking-normal ${hasProblems ? 'text-red-400' : ''}`}> · {healthLabel}</span>
                )}
              </p>
              <p
                className="text-sm font-medium text-gray-200 truncate leading-tight"
                title={isActuallyExpanded ? plexServerName : undefined}
              >
                <span className="sr-only">Connected to Plex server </span>
                {plexServerName}
              </p>
              {update.available && (
                <p className="text-xs text-plex-orange leading-tight whitespace-nowrap" data-testid="sidebar-update-label">
                  Update available
                </p>
              )}
            </div>
            {!isActuallyExpanded && (
              <NavTooltip
                label={`Drovie server${healthLabel ? `: ${healthLabel}` : ''} · Plex: ${plexServerName}${update.available ? ' · Update available' : ''}`}
              />
            )}
          </>
        );
        return (
          <div
            className="mt-auto flex-shrink-0 border-t border-white/10 pt-3 pb-4 relative z-10"
            data-testid="sidebar-plex-server"
          >
            {isAdmin ? (
              <Link
                to="/settings/system/status"
                className={rowClass}
                aria-label={`Drovie server status${healthLabel ? `: ${healthLabel}` : ''}, connected to Plex server ${plexServerName}${update.available ? ', update available' : ''}`}
              >
                {content}
              </Link>
            ) : (
              <div className={rowClass}>{content}</div>
            )}
          </div>
        );
      })()}
    </nav>
  );
});

SideNavigation.displayName = 'SideNavigation';

export default SideNavigation;
