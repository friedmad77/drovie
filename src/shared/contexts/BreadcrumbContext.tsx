import React, { createContext, useContext, useState, useCallback } from 'react';

export interface BreadcrumbItem {
  id: string;
  name: string;
  path: string;
  state?: Record<string, unknown>;
}

interface BreadcrumbContextType {
  breadcrumbs: BreadcrumbItem[];
  addBreadcrumb: (item: BreadcrumbItem) => void;
  removeBreadcrumbsAfter: (id: string) => void;
  clearBreadcrumbs: () => void;
  getBreadcrumbText: () => string;
}

const BreadcrumbContext = createContext<BreadcrumbContextType | undefined>(undefined);

export const BreadcrumbProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([]);

  const addBreadcrumb = useCallback((item: BreadcrumbItem) => {
    setBreadcrumbs(prev => {
      // Check if this breadcrumb already exists
      const existingIndex = prev.findIndex(crumb => crumb.id === item.id);
      
      if (existingIndex !== -1) {
        // If it exists, remove everything after it and replace it
        return [...prev.slice(0, existingIndex), item];
      } else {
        // Add new breadcrumb to the end
        return [...prev, item];
      }
    });
  }, []);

  const removeBreadcrumbsAfter = useCallback((id: string) => {
    setBreadcrumbs(prev => {
      const index = prev.findIndex(crumb => crumb.id === id);
      return index !== -1 ? prev.slice(0, index + 1) : prev;
    });
  }, []);

  const clearBreadcrumbs = useCallback(() => {
    setBreadcrumbs([]);
  }, []);

  const getBreadcrumbText = useCallback(() => {
    if (breadcrumbs.length === 0) return 'Home';
    
    // Generate breadcrumb text: "← Home < Browse < Action Movies"
    // Don't include the current page (last item) in the trail
    const trailNames = breadcrumbs.slice(0, -1).map(crumb => crumb.name);
    return `Home ${trailNames.length > 0 ? '< ' + trailNames.join(' < ') : ''}`;
  }, [breadcrumbs]);

  const value: BreadcrumbContextType = {
    breadcrumbs,
    addBreadcrumb,
    removeBreadcrumbsAfter,
    clearBreadcrumbs,
    getBreadcrumbText
  };

  return (
    <BreadcrumbContext.Provider value={value}>
      {children}
    </BreadcrumbContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useBreadcrumbs = (): BreadcrumbContextType => {
  const context = useContext(BreadcrumbContext);
  if (!context) {
    throw new Error('useBreadcrumbs must be used within a BreadcrumbProvider');
  }
  return context;
};