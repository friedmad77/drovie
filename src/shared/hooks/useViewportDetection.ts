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
 * Width at which the app switches from the phone layout (bottom bar, drawers) to the
 * desktop layout (sidebar). Must match the `lg` screen in tailwind.config.js.
 */
export const LAYOUT_BREAKPOINT = 768;

const computeViewport = (width: number, height: number): ViewportInfo => {
  const isMobile = width < LAYOUT_BREAKPOINT;
  return {
    isMobile,
    // There is no separate tablet layout any more: tablets get the desktop layout. The field
    // stays so the many `isMobile || isTablet` checks keep compiling and meaning "phone layout".
    isTablet: false,
    isDesktop: !isMobile,
    width,
    height,
    orientation: width > height ? 'landscape' : 'portrait',
  };
};

/**
 * Hook to detect viewport size and layout.
 *
 * Phone layout: < LAYOUT_BREAKPOINT (768px). Desktop layout: everything wider, tablets included.
 */
export const useViewportDetection = (): ViewportInfo => {
  const [viewportInfo, setViewportInfo] = useState<ViewportInfo>(() =>
    computeViewport(
      typeof window !== 'undefined' ? window.innerWidth : 1024,
      typeof window !== 'undefined' ? window.innerHeight : 768,
    )
  );

  useEffect(() => {
    const handleResize = () => {
      setViewportInfo(computeViewport(window.innerWidth, window.innerHeight));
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
