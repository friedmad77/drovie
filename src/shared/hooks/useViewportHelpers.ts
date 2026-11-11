import { useViewportDetection } from './useViewportDetection';

/**
 * Helper hook that provides common viewport detection combinations
 * Standardizes naming across the codebase
 */
export const useViewportHelpers = () => {
  const { isMobile, isTablet, isDesktop } = useViewportDetection();

  return {
    isMobile,
    isTablet,
    isDesktop,
    // Common combinations
    isMobileOrTablet: isMobile || isTablet,
    isSmallScreen: isMobile || isTablet,
    isLargeScreen: isDesktop,
  };
};

