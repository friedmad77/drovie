import { useEffect, useCallback, useRef } from 'react';

export interface UseSearchPaginationResult {
  handleLoadMore: () => void;
  handleScroll: () => void;
}

interface UseSearchPaginationParams {
  hasMore: boolean;
  loadingMore: boolean;
  loading: boolean;
  hasSearched: boolean;
  currentPage: number;
  searchMovies: (page?: number, append?: boolean) => Promise<void>;
  searchField: 'movie' | 'person' | 'company' | 'tv';
  tvShowsLength: number;
  moviesLength: number;
  peopleLength: number;
  totalResults: number;
}

export const useSearchPagination = ({
  hasMore,
  loadingMore,
  loading,
  hasSearched,
  currentPage,
  searchMovies,
  searchField,
  tvShowsLength,
  moviesLength,
  peopleLength,
  totalResults
}: UseSearchPaginationParams): UseSearchPaginationResult => {

  const handleLoadMore = useCallback(() => {
    if (hasMore && !loadingMore && !loading && hasSearched) {
      searchMovies(currentPage + 1, true);
    }
  }, [hasMore, loadingMore, loading, hasSearched, currentPage, searchMovies]);

  const handleScroll = useCallback(() => {
    // Get current count based on search field
    const currentCount = searchField === 'tv'
      ? tvShowsLength
      : searchField === 'person'
      ? peopleLength
      : moviesLength;

    // Check conditions for pagination
    if (
      !hasMore ||
      loadingMore ||
      loading ||
      !hasSearched ||
      totalResults <= currentCount
    ) {
      return;
    }

    if (currentCount === 0) {
      return;
    }

    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    const windowHeight = window.innerHeight;
    const docHeight = document.documentElement.offsetHeight;
    
    // Trigger load more when user is within 200px of the bottom
    if (scrollTop + windowHeight >= docHeight - 200) {
      handleLoadMore();
    }
  }, [
    hasMore,
    loadingMore,
    loading,
    hasSearched,
    searchField,
    tvShowsLength,
    moviesLength,
    peopleLength,
    totalResults,
    handleLoadMore
  ]);

  // Throttled scroll handler to prevent performance issues
  const throttledScrollRef = useRef<number | null>(null);
  
  const throttledHandleScroll = useCallback(() => {
    if (throttledScrollRef.current) {
      return;
    }
    
    throttledScrollRef.current = window.requestAnimationFrame(() => {
      handleScroll();
      throttledScrollRef.current = null;
    });
  }, [handleScroll]);

  // Set up scroll listener only when pagination is actually needed
  useEffect(() => {
    // Only add scroll listener if we have search results, more items to load, and sufficient results to warrant pagination
    if (!hasSearched || !hasMore || loading || loadingMore || totalResults < 20) {
      return;
    }

    // Only add listener if we actually have items that could be paginated
    const currentCount = searchField === 'tv'
      ? tvShowsLength
      : searchField === 'person'
      ? peopleLength
      : moviesLength;
    if (currentCount === 0) {
      return;
    }

    // Add scroll listener with passive flag and proper cleanup
    const scrollListener = throttledHandleScroll;
    window.addEventListener('scroll', scrollListener, { passive: true });
    
    return () => {
      window.removeEventListener('scroll', scrollListener);
      if (throttledScrollRef.current) {
        window.cancelAnimationFrame(throttledScrollRef.current);
        throttledScrollRef.current = null;
      }
    };
  }, [throttledHandleScroll, hasSearched, hasMore, loading, loadingMore, totalResults, searchField, moviesLength, tvShowsLength, peopleLength]);

  return {
    handleLoadMore,
    handleScroll
  };
};