import { useState, useEffect, useRef } from 'react';
import { useStickyHeaderContext } from '../../shared/contexts/StickyHeaderContext';

export const useStickyHeader = (sectionId: string) => {
  const [isSticky, setIsSticky] = useState(false);
  const { activeSection, registerSection, unregisterSection, updateSectionState } = useStickyHeaderContext();
  const sectionRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);

  // Only show this header if it's the active section
  const shouldShow = activeSection === sectionId;

  // Register section when component mounts
  useEffect(() => {
    if (sectionRef.current) {
      registerSection(sectionId, sectionRef.current);
    }
    
    return () => {
      unregisterSection(sectionId);
    };
  }, [sectionId, registerSection, unregisterSection]);

  useEffect(() => {
    const handleScroll = () => {
      if (!sectionRef.current) {
        return;
      }

      // Use a consistent fixed threshold for all sections
      const stickyThreshold = 120;
      const sectionRect = sectionRef.current.getBoundingClientRect();
      
      // Always use the section container's top for consistency
      const shouldBeSticky = sectionRect.top <= stickyThreshold && sectionRect.bottom > stickyThreshold + 60;
      const distanceFromThreshold = Math.abs(sectionRect.top - stickyThreshold);
      
      setIsSticky(shouldBeSticky);
      updateSectionState(sectionId, shouldBeSticky, shouldBeSticky ? distanceFromThreshold : Infinity);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    
    // Initial check with a slight delay to ensure DOM is ready
    setTimeout(handleScroll, 100);
    
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [sectionId, updateSectionState]);

  return {
    isSticky,
    shouldShow,
    sectionRef,
    headerRef
  };
};