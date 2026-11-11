import { useState, useEffect } from 'react';

export interface ViewportInfo {
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
}

/**
 * Hook to detect viewport size and device type
 *
 * Mobile: < 768px width
 * Tablet: 768px - 1024px width
 * Desktop: > 1024px width
 *
 * Also checks user agent for mobile devices to catch edge cases
 */
export const useViewportDetection = (): ViewportInfo => {
  const [viewportInfo, setViewportInfo] = useState<ViewportInfo>(() => {
    // Initial state based on window dimensions
    const width = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const height = typeof window !== 'undefined' ? window.innerHeight : 768;
    const isMobileWidth = width < 768;
    const isTabletWidth = width >= 768 && width < 1024;
    const isDesktopWidth = width >= 1024;

    // Check user agent for mobile devices
    const isMobileUserAgent = typeof navigator !== 'undefined'
      ? /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
      : false;

    // Consider it mobile if either width is mobile OR user agent indicates mobile
    const isMobile = isMobileWidth || (isMobileUserAgent && width < 1024);
    const isTablet = !isMobile && isTabletWidth;
    const isDesktop = !isMobile && !isTablet && isDesktopWidth;

    return {
      isMobile,
      isTablet,
      isDesktop,
      width,
      height,
      orientation: width > height ? 'landscape' : 'portrait'
    };
  });

  useEffect(() => {
    const handleResize = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const isMobileWidth = width < 768;
      const isTabletWidth = width >= 768 && width < 1024;
      const isDesktopWidth = width >= 1024;

      // Check user agent for mobile devices
      const isMobileUserAgent = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

      // Consider it mobile if either width is mobile OR user agent indicates mobile
      const isMobile = isMobileWidth || (isMobileUserAgent && width < 1024);
      const isTablet = !isMobile && isTabletWidth;
      const isDesktop = !isMobile && !isTablet && isDesktopWidth;

      setViewportInfo({
        isMobile,
        isTablet,
        isDesktop,
        width,
        height,
        orientation: width > height ? 'landscape' : 'portrait'
      });
    };

    // Debounce resize events
    let timeoutId: number;
    const debouncedResize = () => {
      clearTimeout(timeoutId);
      timeoutId = window.setTimeout(handleResize, 150);
    };

    window.addEventListener('resize', debouncedResize);
    window.addEventListener('orientationchange', handleResize);

    return () => {
      window.removeEventListener('resize', debouncedResize);
      window.removeEventListener('orientationchange', handleResize);
      clearTimeout(timeoutId);
    };
  }, []);

  return viewportInfo;
};
