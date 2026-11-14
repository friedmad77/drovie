import React, { createContext, useContext, useState, useCallback, useRef } from 'react';

interface SectionInfo {
  id: string;
  element: HTMLDivElement;
  headerElement: HTMLElement | null;
  shouldBeSticky: boolean;
  distanceFromThreshold: number;
}

interface StickyHeaderContextType {
  activeSection: string | null;
  registerSection: (sectionId: string, element: HTMLDivElement) => void;
  unregisterSection: (sectionId: string) => void;
  updateSectionState: (sectionId: string, shouldBeSticky: boolean, distanceFromThreshold: number) => void;
}

const StickyHeaderContext = createContext<StickyHeaderContextType | undefined>(undefined);

export const StickyHeaderProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const sectionsRef = useRef<Map<string, SectionInfo>>(new Map());

  const registerSection = useCallback((sectionId: string, element: HTMLDivElement) => {
    const headerElement = element.querySelector('h2, h3') as HTMLElement;
    sectionsRef.current.set(sectionId, {
      id: sectionId,
      element,
      headerElement,
      shouldBeSticky: false,
      distanceFromThreshold: Infinity
    });
  }, []);

  const unregisterSection = useCallback((sectionId: string) => {
    sectionsRef.current.delete(sectionId);
    if (activeSection === sectionId) {
      setActiveSection(null);
    }
  }, [activeSection]);

  const updateSectionState = useCallback((sectionId: string, shouldBeSticky: boolean, distanceFromThreshold: number) => {
    const section = sectionsRef.current.get(sectionId);
    if (section) {
      section.shouldBeSticky = shouldBeSticky;
      section.distanceFromThreshold = distanceFromThreshold;
      
      // Determine which section should be active
      const stickySections = Array.from(sectionsRef.current.values()).filter(s => s.shouldBeSticky);
      
      if (stickySections.length === 0) {
        setActiveSection(null);
      } else if (stickySections.length === 1) {
        // Only one section is sticky, use it
        setActiveSection(stickySections[0].id);
      } else {
        // Multiple sections are sticky, find the one with the smallest distance from threshold
        const closestSection = stickySections.reduce((closest, current) => {
          // If distances are very close (within 20px), prefer the one that appears first on page
          if (Math.abs(current.distanceFromThreshold - closest.distanceFromThreshold) < 20) {
            const sectionOrder = ['user-requests', 'pending-approvals', 'popular-requests', 'featured-movies', 'in-theaters', 'streaming', 'streaming-tv', 'recently-added', 'request-stats'];
            const currentIndex = sectionOrder.indexOf(current.id);
            const closestIndex = sectionOrder.indexOf(closest.id);
            return currentIndex < closestIndex ? current : closest;
          }
          return current.distanceFromThreshold < closest.distanceFromThreshold ? current : closest;
        });
        setActiveSection(closestSection.id);
      }
    }
  }, []);

  return (
    <StickyHeaderContext.Provider value={{ 
      activeSection,
      registerSection,
      unregisterSection,
      updateSectionState
    }}>
      {children}
    </StickyHeaderContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useStickyHeaderContext = () => {
  const context = useContext(StickyHeaderContext);
  if (context === undefined) {
    throw new Error('useStickyHeaderContext must be used within a StickyHeaderProvider');
  }
  return context;
};

/** Like useStickyHeaderContext, but returns null outside a provider. */
// eslint-disable-next-line react-refresh/only-export-components
export const useOptionalStickyHeaderContext = () => useContext(StickyHeaderContext) ?? null;
