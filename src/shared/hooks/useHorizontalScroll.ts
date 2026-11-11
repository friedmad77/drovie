import { useState, useRef, useCallback, useEffect } from 'react';

interface UseHorizontalScrollOptions {
  /**
   * Whether to enable scroll tracking
   * @default true
   */
  enabled?: boolean;
  
  /**
   * Minimum width for the scrollbar indicator (as percentage)
   * @default 20
   */
  minScrollbarWidth?: number;
}

interface UseHorizontalScrollReturn {
  /** Current scroll position as percentage (0-100) */
  scrollPosition: number;
  
  /** Current scrollbar width as percentage (minScrollbarWidth-100) */
  scrollbarWidth: number;
  
  /** Ref to attach to the scrollable container */
  scrollContainerRef: React.RefObject<HTMLDivElement>;
  
  /** Function to manually update scroll indicators */
  updateScrollIndicator: () => void;
  
  /** Scroll event handler (for manual attachment if needed) */
  handleScroll: () => void;
}

/**
 * Custom hook for managing horizontal scroll indicators and position tracking.
 * 
 * This hook consolidates the scroll logic that was previously duplicated across
 * 8+ movie list components in the application.
 * 
 * @param itemCount - Number of items in the scrollable container
 * @param options - Configuration options
 * @returns Object containing scroll state, refs, and handlers
 * 
 * @example
 * ```tsx
 * const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(movies.length);
 * 
 * return (
 *   <div>
 *     <div ref={scrollContainerRef} className="flex overflow-x-auto">
 *       {movies.map(movie => <MovieCard key={movie.id} movie={movie} />)}
 *     </div>
 *     {scrollbarWidth < 100 && (
 *       <div className="scroll-indicator-container">
 *         <div 
 *           className="scroll-indicator" 
 *           style={{ left: `${scrollPosition}%`, width: `${scrollbarWidth}%` }}
 *         />
 *       </div>
 *     )}
 *   </div>
 * );
 * ```
 */
export const useHorizontalScroll = (
  itemCount: number,
  options: UseHorizontalScrollOptions = {}
): UseHorizontalScrollReturn => {
  const {
    enabled = true,
    minScrollbarWidth = 20
  } = options;

  const [scrollPosition, setScrollPosition] = useState(0);
  const [scrollbarWidth, setScrollbarWidth] = useState(minScrollbarWidth);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const updateScrollIndicator = useCallback(() => {
    if (!enabled || !scrollContainerRef.current) {
      return;
    }

    const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
    const maxScrollLeft = scrollWidth - clientWidth;
    
    if (maxScrollLeft <= 0) {
      setScrollPosition(0);
      setScrollbarWidth(100);
    } else {
      // Calculate the position as a percentage of the track
      const position = (scrollLeft / maxScrollLeft) * 100;
      setScrollPosition(Math.min(100, Math.max(0, position)));
      
      // Calculate scrollbar width based on visible content ratio
      const visibleRatio = clientWidth / scrollWidth;
      const barWidth = Math.max(minScrollbarWidth, visibleRatio * 100);
      setScrollbarWidth(barWidth);
    }
  }, [enabled, minScrollbarWidth]);

  const handleScroll = useCallback(() => {
    updateScrollIndicator();
  }, [updateScrollIndicator]);

  // Update scroll indicator when items change
  useEffect(() => {
    if (!enabled) return;
    
    updateScrollIndicator();
    
    // Use requestAnimationFrame for better performance
    const rafId = requestAnimationFrame(updateScrollIndicator);
    return () => cancelAnimationFrame(rafId);
  }, [itemCount, updateScrollIndicator, enabled]);

  // Set up scroll and resize listeners
  useEffect(() => {
    if (!enabled) return;
    
    const container = scrollContainerRef.current;
    if (container && itemCount > 0) {
      container.addEventListener('scroll', handleScroll, { passive: true });
      
      const resizeObserver = new ResizeObserver(() => {
        updateScrollIndicator();
      });
      resizeObserver.observe(container);
      
      return () => {
        container.removeEventListener('scroll', handleScroll);
        resizeObserver.disconnect();
      };
    }
  }, [itemCount, handleScroll, updateScrollIndicator, enabled]);

  return {
    scrollPosition,
    scrollbarWidth,
    scrollContainerRef,
    updateScrollIndicator,
    handleScroll
  };
};