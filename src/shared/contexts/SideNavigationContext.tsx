import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';
import { SIDEBAR_WIDTH_DEFAULT, clampSidebarWidth, parseSidebarWidth } from '../utils/sidebarWidth';

interface SideNavigationContextType {
  isExpanded: boolean;
  setIsExpanded: (expanded: boolean) => void;
  /** What the page reserves for the sidebar: the expanded width, or the icon rail's. */
  sidebarWidth: number;
  /** The width the sidebar has when expanded. Dragging its edge changes it. */
  expandedWidth: number;
  setExpandedWidth: (width: number) => void;
  /** True while the edge is being dragged, so width transitions can be switched off. */
  isResizing: boolean;
  setIsResizing: (resizing: boolean) => void;
  isHoverExpanded: boolean;
  setIsHoverExpanded: (expanded: boolean) => void;
}

const SideNavigationContext = createContext<SideNavigationContextType | undefined>(undefined);

const STORAGE_KEY = 'sideNavExpanded';
const WIDTH_STORAGE_KEY = 'sideNavWidth';
/** The default expanded width. The live value is `expandedWidth`, which the user can drag. */
export const EXPANDED_WIDTH = SIDEBAR_WIDTH_DEFAULT;
export const COLLAPSED_WIDTH = 72; // 72px (w-[72px]) - sized for centered icons

// localStorage can throw (blocked storage, sandboxed frames); fall back rather than crash.
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Preference just won't persist.
  }
}

interface SideNavigationProviderProps {
  children: ReactNode;
}

/** Below this width the sidebar starts collapsed to icons unless the user has chosen otherwise. */
const EXPANDED_BY_DEFAULT_MIN_WIDTH = 1024;

export const SideNavigationProvider: React.FC<SideNavigationProviderProps> = ({ children }) => {
  // Load initial state from localStorage. With no saved choice, start expanded on wide screens
  // and as icons on tablet-sized ones, where a 240px sidebar would squeeze the content.
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    const stored = readStorage(STORAGE_KEY);
    if (stored !== null) return stored === 'true';
    return typeof window === 'undefined' || window.innerWidth >= EXPANDED_BY_DEFAULT_MIN_WIDTH;
  });
  const [expandedWidth, setExpandedWidthState] = useState<number>(() =>
    parseSidebarWidth(readStorage(WIDTH_STORAGE_KEY)),
  );
  const [isResizing, setIsResizing] = useState(false);

  // Hover state for temporary expansion
  const [isHoverExpanded, setIsHoverExpanded] = useState<boolean>(false);

  // Persist state to localStorage whenever it changes
  useEffect(() => {
    writeStorage(STORAGE_KEY, String(isExpanded));
  }, [isExpanded]);

  // Written once a drag ends, not on every pointer move.
  useEffect(() => {
    if (!isResizing) writeStorage(WIDTH_STORAGE_KEY, String(expandedWidth));
  }, [expandedWidth, isResizing]);

  const setExpandedWidth = useMemo(
    () => (width: number) => setExpandedWidthState(clampSidebarWidth(width)),
    [],
  );

  // Only use persistent expanded state for sidebar width (not hover)
  const sidebarWidth = isExpanded ? expandedWidth : COLLAPSED_WIDTH;

  // Memoize context value to prevent unnecessary re-renders of all consumers
  const contextValue = useMemo(() => ({
    isExpanded,
    setIsExpanded,
    sidebarWidth,
    expandedWidth,
    setExpandedWidth,
    isResizing,
    setIsResizing,
    isHoverExpanded,
    setIsHoverExpanded
  }), [isExpanded, sidebarWidth, expandedWidth, setExpandedWidth, isResizing, isHoverExpanded]);

  return (
    <SideNavigationContext.Provider value={contextValue}>
      {children}
    </SideNavigationContext.Provider>
  );
};

export const useSideNavigation = (): SideNavigationContextType => {
  const context = useContext(SideNavigationContext);
  if (context === undefined) {
    throw new Error('useSideNavigation must be used within a SideNavigationProvider');
  }
  return context;
};
