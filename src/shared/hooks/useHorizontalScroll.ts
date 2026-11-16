import { useState, useRef, useCallback, useEffect } from 'react';
import { wantsScrollRestore } from '../utils/navigationHistory';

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

  /**
   * Stable id for this shelf on its page (e.g. the section id). When set, the
   * shelf's horizontal position is remembered per history entry and restored
   * when you come back to the page (PLX-309).
   */
  restoreKey?: string;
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
/**
 * Horizontal shelf positions (PLX-309), keyed by history entry and by pathname,
 * mirroring how `ScrollToTop` restores the window: a back navigation lands on
 * the same history entry, and the detail pages' close button pushes with
 * `restoreScroll` state, which falls back to the last position on that path.
 */
const byEntry = new Map<string, number>();
const byPath = new Map<string, number>();

const historyState = () =>
  (window.history.state ?? null) as { key?: string; usr?: unknown } | null;

const entryKey = (restoreKey: string) => `${historyState()?.key ?? 'default'}|${restoreKey}`;
const pathKey = (restoreKey: string) => `${window.location.pathname}|${restoreKey}`;

const savedPosition = (restoreKey: string): number | undefined => {
  const entry = byEntry.get(entryKey(restoreKey));
  if (entry !== undefined) return entry;
  return wantsScrollRestore(historyState()?.usr) ? byPath.get(pathKey(restoreKey)) : undefined;
};

export const useHorizontalScroll = (
  itemCount: number,
  options: UseHorizontalScrollOptions = {}
): UseHorizontalScrollReturn => {
  const {
    enabled = true,
    minScrollbarWidth = 20,
    restoreKey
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
    const container = scrollContainerRef.current;
    if (restoreKey && container) {
      byEntry.set(entryKey(restoreKey), container.scrollLeft);
      byPath.set(pathKey(restoreKey), container.scrollLeft);
    }
  }, [updateScrollIndicator, restoreKey]);

  // Put the shelf back where it was when this history entry was last shown.
  // Items can arrive after mount, so retry for a moment until the shelf is wide
  // enough, and give up if the user starts scrolling it.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!enabled || !restoreKey || restoredRef.current || itemCount === 0) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const target = savedPosition(restoreKey);
    restoredRef.current = true;
    if (!target) return;

    let frame = 0;
    const started = performance.now();
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      container.removeEventListener('wheel', stop);
      container.removeEventListener('touchstart', stop);
      container.removeEventListener('pointerdown', stop);
    };
    const tick = () => {
      container.scrollLeft = target;
      const reached = Math.abs(container.scrollLeft - target) <= 1;
      if (reached || performance.now() - started > 2000) {
        stop();
        updateScrollIndicator();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    container.addEventListener('wheel', stop, { passive: true });
    container.addEventListener('touchstart', stop, { passive: true });
    container.addEventListener('pointerdown', stop);
    tick();
    return stop;
  }, [enabled, restoreKey, itemCount, updateScrollIndicator]);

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