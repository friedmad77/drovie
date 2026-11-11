import { useEffect, useRef } from 'react';
import { useStickyHeaderContext } from '../../shared/contexts/StickyHeaderContext';
import { useHeaderHeight } from './useHeaderHeight';

export const useSectionDetection = (sectionId: string) => {
  // Use a try-catch to handle context not being available
  let contextAvailable = false;
  let registerSection: ((sectionId: string, element: HTMLDivElement) => void), unregisterSection: ((sectionId: string) => void), updateSectionState: ((sectionId: string, shouldBeSticky: boolean, distanceFromThreshold: number) => void);
  
  try {
    const context = useStickyHeaderContext();
    registerSection = context.registerSection;
    unregisterSection = context.unregisterSection;
    updateSectionState = context.updateSectionState;
    contextAvailable = true;
  } catch {
    // Context not available, use no-op functions
    registerSection = () => {};
    unregisterSection = () => {};
    updateSectionState = () => {};
  }
  
  const sectionRef = useRef<HTMLDivElement>(null);
  const headerHeight = useHeaderHeight();

  // Register section when component mounts (only if context is available)
  useEffect(() => {
    if (contextAvailable && sectionRef.current) {
      registerSection(sectionId, sectionRef.current);
    }
    
    return () => {
      if (contextAvailable) {
        unregisterSection(sectionId);
      }
    };
  }, [sectionId, registerSection, unregisterSection, contextAvailable]);

  useEffect(() => {
    // Only set up scroll handling if context is available
    if (!contextAvailable) return;
    
    const handleScroll = () => {
      if (!sectionRef.current) {
        return;
      }

      const stickyThreshold = headerHeight;
      const sectionRect = sectionRef.current.getBoundingClientRect();
      
      // Always use the section container's top for consistency
      const shouldBeSticky = sectionRect.top <= stickyThreshold && sectionRect.bottom > stickyThreshold + 60;
      const distanceFromThreshold = Math.abs(sectionRect.top - stickyThreshold);
      
      updateSectionState(sectionId, shouldBeSticky, shouldBeSticky ? distanceFromThreshold : Infinity);
    };

    // Throttled scroll handler for better performance
    let ticking = false;
    const throttledHandleScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          handleScroll();
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', throttledHandleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    
    // Initial check with a slight delay to ensure DOM is ready
    setTimeout(handleScroll, 100);
    
    return () => {
      window.removeEventListener('scroll', throttledHandleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [sectionId, updateSectionState, contextAvailable, headerHeight]);

  return {
    sectionRef
  };
};