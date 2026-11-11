import React, { useState, useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react';
import { api } from '../../../shared/utils/api';
import { MovieCard } from '../../movies/components/MovieCard';
import { TVShowCard } from '../../tv-shows/components/TVShowCard';
import { Card } from '../../../shared/components/ui/Card';
import { ChevronRight, List, RefreshCw, Pin } from '../../../shared/components/ui/icons';
import { DevelopmentBadge } from '../../../shared/components/ui/DevelopmentBadge';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useHorizontalScroll } from '../../../shared/hooks/useHorizontalScroll';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { Movie, CuratedList } from '../../../shared/types';
import { TVShow } from '../../tv-shows/types';

interface ListItem {
  id: number;
  media_type: 'movie' | 'tv';
  list_position: number;
  request_status?: string;
  request_id?: number;
  overview: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  vote_average: number;
  genre_ids: number[];
  title?: string;
  release_date?: string;
  name?: string;
  first_air_date?: string;
}

interface ListItemsResponse {
  items: ListItem[];
  pagination: {
    page: number;
    per_page: number;
    total_count: number;
    total_pages: number;
    has_next: boolean;
    has_prev: boolean;
  };
}

interface PinnedListSectionProps {
  listId: number;
  listName: string;
}

export interface PinnedListSectionRef {
  refresh: () => Promise<void>;
}

// Interactive scrollbar component (same pattern as MovieListSection)
interface InteractiveScrollbarProps {
  scrollPosition: number;
  scrollbarWidth: number;
  onScroll: (position: number) => void;
}

const InteractiveScrollbar: React.FC<InteractiveScrollbarProps> = ({
  scrollPosition,
  scrollbarWidth,
  onScroll
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);

    if (trackRef.current) {
      const rect = trackRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const trackWidth = rect.width;
      const position = Math.max(0, Math.min(100, (clickX / trackWidth) * 100));
      onScroll(position);
    }
  }, [onScroll]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging || !trackRef.current) return;

    const rect = trackRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const trackWidth = rect.width;
    const position = Math.max(0, Math.min(100, (clickX / trackWidth) * 100));
    onScroll(position);
  }, [isDragging, onScroll]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Global mouse events for dragging
  useEffect(() => {
    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isDragging, handleMouseMove, handleMouseUp]);

  return (
    <div className="mt-2 mx-4">
      <div
        ref={trackRef}
        className="h-1 bg-gray-900/30 rounded-full relative overflow-hidden cursor-pointer hover:bg-gray-800/40 transition-colors opacity-60 hover:opacity-80"
        onMouseDown={handleMouseDown}
      >
        <div
          className={`h-full bg-gray-500/40 rounded-full absolute transition-all ease-out ${
            isDragging ? 'duration-0' : 'duration-150'
          } hover:bg-gray-400/60`}
          style={{
            width: `${scrollbarWidth}%`,
            left: `${scrollPosition * (100 - scrollbarWidth) / 100}%`
          }}
        />
      </div>
    </div>
  );
};

export const PinnedListSection = forwardRef<PinnedListSectionRef, PinnedListSectionProps>(({ listId, listName }, ref) => {
  const { navigateToMovie, navigateToTVShow, navigateToList } = useDetailsNavigation();
  const [items, setItems] = useState<ListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pagination, setPagination] = useState<ListItemsResponse['pagination'] | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const sectionId = `pinned-list-${listId}`;
  const { sectionRef } = useSectionDetection(sectionId);
  const { scrollPosition, scrollbarWidth, scrollContainerRef } = useHorizontalScroll(items.length);

  // Ref for horizontal scroll load-more detection
  const loadMoreTriggerRef = useRef<HTMLDivElement>(null);

  const fetchItems = useCallback(async (page: number, bypassCache = false) => {
    try {
      if (page === 1 && !bypassCache) {
        setLoading(true);
      } else if (page === 1 && bypassCache) {
        setIsRefreshing(true);
      } else {
        setItemsLoading(true);
      }

      const data: ListItemsResponse = await api.getListItems(listId, page, bypassCache);
      const newItems = data.items || [];

      if (page === 1) {
        setItems(newItems);
      } else {
        setItems(prev => [...prev, ...newItems]);
      }

      setPagination(data.pagination);
      setCurrentPage(page);
    } catch (err) {
      console.error(`Failed to fetch items for pinned list ${listId}:`, err);
      setError('Failed to load items');
    } finally {
      setLoading(false);
      setItemsLoading(false);
      setIsRefreshing(false);
    }
  }, [listId]);

  // Expose refresh method via ref
  useImperativeHandle(ref, () => ({
    refresh: () => fetchItems(1, true)
  }));

  // Local refresh handler for inline button
  const handleRefresh = useCallback(() => {
    fetchItems(1, true);
  }, [fetchItems]);

  // Fetch initial items
  useEffect(() => {
    fetchItems(1);
  }, [fetchItems]);

  // Horizontal scroll pagination - load more when scrolling near the right edge
  useEffect(() => {
    if (!loadMoreTriggerRef.current || itemsLoading || !pagination?.has_next) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry.isIntersecting && !itemsLoading && pagination?.has_next) {
          fetchItems(currentPage + 1);
        }
      },
      {
        root: scrollContainerRef.current,
        threshold: 0.1,
        rootMargin: '0px 200px 0px 0px' // Trigger when 200px from right edge
      }
    );

    if (loadMoreTriggerRef.current) {
      observer.observe(loadMoreTriggerRef.current);
    }

    return () => {
      observer.disconnect();
    };
  }, [itemsLoading, pagination?.has_next, currentPage, fetchItems, scrollContainerRef]);

  const handleItemClick = useCallback((item: ListItem) => {
    if (!item || typeof item.id !== 'number' || item.id <= 0) {
      console.error('Cannot navigate to details: Invalid item data', item);
      return;
    }

    if (item.media_type === 'tv') {
      const tvShow: TVShow = {
        id: item.id,
        name: item.name || item.title || '',
        title: item.title,
        overview: item.overview,
        poster_path: item.poster_path,
        backdrop_path: item.backdrop_path ?? null,
        first_air_date: item.first_air_date || item.release_date || '',
        vote_average: item.vote_average,
        genre_ids: item.genre_ids,
      };

      navigateToTVShow({ tvShow, context: 'discover' });
    } else {
      const movie: Movie = {
        id: item.id,
        title: item.title || item.name || '',
        overview: item.overview,
        poster_path: item.poster_path,
        backdrop_path: item.backdrop_path ?? null,
        release_date: item.release_date || item.first_air_date || '',
        vote_average: item.vote_average,
        genre_ids: item.genre_ids,
      };

      navigateToMovie({ movie, context: 'discover' });
    }
  }, [navigateToMovie, navigateToTVShow]);

  const handleHeaderClick = useCallback(() => {
    navigateToList({
      list: {
        id: listId,
        name: listName,
        description: '',
        category: '',
        media_type: 'mixed',
        movie_count: 0,
        tv_count: 0,
        item_count: 0,
        is_pinned: true,
      } as CuratedList,
      context: 'discover',
    });
  }, [listId, listName, navigateToList]);

  // Loading skeleton - horizontal row
  if (loading) {
    return (
      <div ref={sectionRef} className="mb-8">
        {/* Section Header */}
        <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Pin className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <button onClick={handleHeaderClick} className="group min-w-0 inline-flex items-center cursor-pointer">
              <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">{listName}</h2>
              <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
            </button>
            <DevelopmentBadge sectionId={sectionId} />
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

        {/* Loading Skeleton - Horizontal Row */}
        <div className="flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2">
          {[...Array(12)].map((_, i) => (
            <div key={i} className="animate-pulse flex-shrink-0 w-36 sm:w-44">
              <div className="bg-plex-gray rounded-lg aspect-[2/3] mb-2"></div>
              <div className="h-4 bg-plex-gray rounded mb-1"></div>
              <div className="h-3 bg-plex-gray rounded w-3/4"></div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Error or empty state
  if (error || items.length === 0) {
    return (
      <div ref={sectionRef} className="mb-8">
        {/* Section Header */}
        <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
          <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
            <Pin className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
            <button onClick={handleHeaderClick} className="group min-w-0 inline-flex items-center cursor-pointer">
              <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">{listName}</h2>
              <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
            </button>
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
              title="Refresh"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <DevelopmentBadge sectionId={sectionId} />
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

        <Card className="text-center py-8">
          <List className="w-10 h-10 text-gray-400 mx-auto mb-3" />
          <p className="text-gray-300 mb-1">
            {error || 'No items found in this list'}
          </p>
          <p className="text-sm text-gray-400">
            This list may need to be synced.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div ref={sectionRef} className="mb-8">
      {/* Section Header */}
      <div className="flex items-center space-x-2 sm:space-x-3 mb-4 sm:mb-6">
        <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
          <Pin className="h-5 w-5 sm:h-6 sm:w-6 text-plex-orange flex-shrink-0" />
          <button onClick={handleHeaderClick} className="group min-w-0 inline-flex items-center cursor-pointer">
            <h2 className="text-base sm:text-2xl font-bold text-white truncate group-hover:underline decoration-2 underline-offset-4 transition-all">{listName}</h2>
            <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5 text-white/70 ml-1 flex-shrink-0 transition-all duration-200 group-hover:text-white group-hover:translate-x-0.5" />
          </button>
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="ml-1 sm:ml-2 p-1 sm:p-1.5 rounded-lg bg-plex-gray/50 hover:bg-plex-gray/70 transition-colors disabled:opacity-50 flex-shrink-0"
            title="Refresh"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 sm:h-4 sm:w-4 text-plex-orange ${isRefreshing ? 'animate-spin' : ''}`}
            />
          </button>
          <DevelopmentBadge sectionId={sectionId} />
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>

      {/* Horizontal Scrolling Row */}
      <div>
        <div
          ref={scrollContainerRef}
          className="flex gap-3 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 pt-1 px-1"
        >
          {items.map((item, index) => (
            <div
              key={`${item.media_type}-${item.id}-${index}`}
              className="flex-shrink-0 w-36 sm:w-44"
            >
              {item.media_type === 'tv' ? (
                <TVShowCard
                  tvShow={{
                    id: item.id,
                    name: item.name || item.title || '',
                    title: item.title,
                    overview: item.overview,
                    poster_path: item.poster_path,
                    backdrop_path: item.backdrop_path ?? null,
                    first_air_date: item.first_air_date || item.release_date || '',
                    vote_average: item.vote_average,
                    genre_ids: item.genre_ids,
                  } as TVShow}
                  onClick={() => handleItemClick(item)}
                  hideCardActionsMenu={true}
                />
              ) : (
                <MovieCard
                  movie={{
                    id: item.id,
                    title: item.title || item.name || '',
                    overview: item.overview,
                    poster_path: item.poster_path,
                    backdrop_path: item.backdrop_path ?? null,
                    release_date: item.release_date || item.first_air_date || '',
                    vote_average: item.vote_average,
                    genre_ids: item.genre_ids,
                  } as Movie}
                  onClick={() => handleItemClick(item)}
                  showGenres={false}
                  showRating={true}
                  hideCardActionsMenu={true}
                />
              )}
            </div>
          ))}

          {/* Load more trigger - positioned at the end of the row */}
          {pagination?.has_next && (
            <div
              ref={loadMoreTriggerRef}
              className="flex-shrink-0 w-36 sm:w-44 flex items-center justify-center"
            >
              {itemsLoading && (
                <div className="flex flex-col items-center justify-center text-gray-400">
                  <RefreshCw className="w-6 h-6 animate-spin mb-2" />
                  <span className="text-xs">Loading...</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Interactive horizontal scrollbar */}
        {items.length > 0 && scrollbarWidth < 100 && (
          <InteractiveScrollbar
            scrollPosition={scrollPosition}
            scrollbarWidth={scrollbarWidth}
            onScroll={(position) => {
              if (scrollContainerRef.current) {
                const { scrollWidth, clientWidth } = scrollContainerRef.current;
                const maxScrollLeft = scrollWidth - clientWidth;
                const targetScrollLeft = (position / 100) * maxScrollLeft;
                scrollContainerRef.current.scrollLeft = targetScrollLeft;
              }
            }}
          />
        )}
      </div>
    </div>
  );
});
