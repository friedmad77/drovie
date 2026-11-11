import React, { useEffect, useRef } from 'react';
import { Loader2 } from '../../../shared/components/ui/icons';

interface SearchPaginationProps {
  hasMore: boolean;
  loadingMore: boolean;
  loading: boolean;
  hasSearched: boolean;
  onLoadMore: () => void;
  searchField: 'movie' | 'person' | 'company' | 'tv';
  currentResults: number;
  totalResults: number;
}

export const SearchPagination: React.FC<SearchPaginationProps> = ({
  hasMore,
  loadingMore,
  loading,
  hasSearched,
  onLoadMore,
  searchField,
  currentResults,
  totalResults
}) => {
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // Infinite scroll with intersection observer
  useEffect(() => {
    if (!loadMoreRef.current || loadingMore || !hasMore || loading || !hasSearched) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry.isIntersecting && !loadingMore && hasMore) {
          onLoadMore();
        }
      },
      {
        threshold: 0.1,
        rootMargin: '100px' // Start loading when element is 100px away from viewport
      }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }

    return () => {
      observer.disconnect();
    };
  }, [loadingMore, hasMore, loading, hasSearched, onLoadMore]);
  
  if (!hasSearched || loading || currentResults === 0) {
    return null;
  }

  return (
    <div className="flex flex-col items-center space-y-4 py-8">
      {/* Infinite scroll trigger and loading indicator */}
      {hasMore && (
        <div ref={loadMoreRef} className="text-center py-4">
          {loadingMore && (
            <div className="flex items-center justify-center space-x-2 text-gray-400">
              <Loader2 className="h-5 w-5 animate-spin text-plex-orange" />
              <span>Loading more {searchField === 'tv' ? 'TV shows' : searchField === 'person' ? 'people' : 'results'}...</span>
            </div>
          )}
        </div>
      )}
      
      {/* Final results info */}
      {!hasMore && currentResults > 0 && (
        <div className="text-center text-gray-400 text-sm">
          Loaded all {totalResults.toLocaleString()} {searchField === 'tv' ? 'TV shows' : searchField === 'person' ? 'people' : 'results'}
        </div>
      )}
    </div>
  );
};