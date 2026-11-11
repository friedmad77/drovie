import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';

interface SideNavigationContextType {
  isExpanded: boolean;
  setIsExpanded: (expanded: boolean) => void;
  sidebarWidth: number;
  isHoverExpanded: boolean;
  setIsHoverExpanded: (expanded: boolean) => void;
}

const SideNavigationContext = createContext<SideNavigationContextType | undefined>(undefined);

const STORAGE_KEY = 'sideNavExpanded';
export const EXPANDED_WIDTH = 256; // 64 * 4 = 256px (w-64)
export const COLLAPSED_WIDTH = 72; // 72px (w-[72px]) - sized for centered icons

interface SideNavigationProviderProps {
  children: ReactNode;
}

export const SideNavigationProvider: React.FC<SideNavigationProviderProps> = ({ children }) => {
  // Load initial state from localStorage, default to expanded
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored !== null ? stored === 'true' : true;
  });

  // Hover state for temporary expansion
  const [isHoverExpanded, setIsHoverExpanded] = useState<boolean>(false);

  // Persist state to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, String(isExpanded));
  }, [isExpanded]);

  // Only use persistent expanded state for sidebar width (not hover)
  // Memoize sidebarWidth to prevent unnecessary recalculations
  const sidebarWidth = useMemo(() => {
    return isExpanded ? EXPANDED_WIDTH : COLLAPSED_WIDTH;
  }, [isExpanded]);

  // Memoize context value to prevent unnecessary re-renders of all consumers
  const contextValue = useMemo(() => ({
    isExpanded,
    setIsExpanded,
    sidebarWidth,
    isHoverExpanded,
    setIsHoverExpanded
  }), [isExpanded, setIsExpanded, sidebarWidth, isHoverExpanded, setIsHoverExpanded]);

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

