import { useMemo } from 'react';
import { useSideNavigation } from '../contexts/SideNavigationContext';
import { useViewportDetection } from './useViewportDetection';

/**
 * Hook that provides sidebar-aware positioning styles and values
 * Consolidates the common pattern of checking isDesktop and sidebarWidth
 */
export const useSidebarLayout = () => {
  const { sidebarWidth } = useSideNavigation();
  const { isDesktop } = useViewportDetection();

  return useMemo(() => {
    const leftOffset = isDesktop ? sidebarWidth : 0;
    const marginLeft = isDesktop ? sidebarWidth : 0;

    return {
      isDesktop,
      leftOffset,
      marginLeft,
      // Pre-computed style object for fixed positioning (left offset)
      fixedStyle: {
        left: `${leftOffset}px`,
      },
      // Pre-computed style object for margin-based positioning
      marginStyle: {
        marginLeft: `${marginLeft}px`,
      },
      // Combined style for fixed positioning with right: 0
      fixedWithRightStyle: {
        left: `${leftOffset}px`,
        right: '0',
      },
    };
  }, [isDesktop, sidebarWidth]);
};

