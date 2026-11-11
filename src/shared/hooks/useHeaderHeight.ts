import { useState, useEffect, useCallback } from 'react';

interface HeaderHeightResult {
  /** Total header height including stacked elements (use for positioning) */
  headerHeight: number;
  /** Base app header height only, excludes stacked elements (use for sticky detection) */
  baseHeaderHeight: number;
}

export const useHeaderHeight = (): number => {
  const result = useHeaderHeightDetailed();
  return result.headerHeight;
};

export const useHeaderHeightDetailed = (): HeaderHeightResult => {
  const [heights, setHeights] = useState<HeaderHeightResult>({
    headerHeight: 64,
    baseHeaderHeight: 64
  });

  const calculateHeaderHeight = useCallback(() => {
    // Prefer measuring the real rendered app header (includes iOS safe-area inset)
    const appHeader = document.querySelector('[data-app-header="true"]') as HTMLElement | null;
    const baseHeight = appHeader?.getBoundingClientRect().height ?? 64;

    // Any additional fixed/sticky bars stacked under the app header can opt-in
    // by setting `data-header-stack="true"` when they are active.
    const stacked = Array.from(
      document.querySelectorAll('[data-header-stack="true"]')
    ) as HTMLElement[];

    const stackedHeight = stacked.reduce((sum, el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return sum;
      if (style.position !== 'fixed' && style.position !== 'sticky') return sum;
      return sum + el.getBoundingClientRect().height;
    }, 0);

    setHeights({
      headerHeight: baseHeight + stackedHeight,
      baseHeaderHeight: baseHeight
    });
  }, []);

  useEffect(() => {
    // Calculate initially with a delay to ensure DOM is ready
    const timeoutId = setTimeout(calculateHeaderHeight, 100);

    // Recalculate on scroll (for when search becomes sticky/unsticky)
    const throttledScroll = (() => {
      let ticking = false;
      return () => {
        if (!ticking) {
          requestAnimationFrame(() => {
            calculateHeaderHeight();
            ticking = false;
          });
          ticking = true;
        }
      };
    })();

    // Recalculate on resize (for responsive changes)
    const throttledResize = (() => {
      let ticking = false;
      return () => {
        if (!ticking) {
          requestAnimationFrame(() => {
            calculateHeaderHeight();
            ticking = false;
          });
          ticking = true;
        }
      };
    })();

    window.addEventListener('scroll', throttledScroll, { passive: true });
    window.addEventListener('resize', throttledResize, { passive: true });

    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener('scroll', throttledScroll);
      window.removeEventListener('resize', throttledResize);
    };
  }, [calculateHeaderHeight]);

  return heights;
};