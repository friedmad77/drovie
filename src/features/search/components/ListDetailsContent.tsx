import React, { useState, useEffect, useRef } from 'react';
import { MovieCard } from '../../movies/components/MovieCard';
import { TVShowCard } from '../../tv-shows/components/TVShowCard';
import { Card } from '../../../shared/components/ui/Card';
import { List, Star, Trophy, Calendar, Film, RefreshCw, Pin, PinFilled, MoreVertical } from '../../../shared/components/ui/icons';
import { BottomDrawer } from '../../../shared/components/ui/BottomDrawer';
import { Movie } from '../../../shared/types';
import { TVShow } from '../../tv-shows/types';
import { useListItems, ListItem } from '../../lists/hooks/useListItems';
import { useAuth } from '../../authentication/AuthContext';
import { api } from '../../../shared/utils/api';

const categoryIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  'awards': Trophy,
  'decades': Calendar,
  'festivals': Film,
  'collections': List,
  'streaming': Film,
  'trending': Star,
};

const categoryColors: Record<string, string> = {
  'awards': 'bg-yellow-600/20 border-yellow-600/30 text-yellow-400',
  'decades': 'bg-blue-600/20 border-blue-600/30 text-blue-400',
  'festivals': 'bg-purple-600/20 border-purple-600/30 text-purple-400',
  'collections': 'bg-green-600/20 border-green-600/30 text-green-400',
  'streaming': 'bg-red-600/20 border-red-600/30 text-red-400',
  'trending': 'bg-orange-600/20 border-orange-600/30 text-orange-400',
};

export interface ListDetailsContentProps {
  /** List ID to display */
  listId: number;
  /** Whether this content is rendered inside a drawer */
  isInDrawer?: boolean;
  /** Scroll container ref for drawer mode (uses window scroll otherwise) */
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  /** Callback when back navigation is requested */
  onBack?: () => void;
  /** Callback for navigation within drawer (movies, tv shows) */
  onNavigate?: (type: 'movie' | 'tvshow', id: number, data?: Movie | TVShow) => void;
}

/**
 * ListDetailsContent - Reusable list details component for drawer
 *
 * This component contains all the rendering logic for curated list details
 * and is designed to work in the mobile drawer.
 *
 * When `isInDrawer` is true:
 * - Uses scrollContainerRef for scroll tracking
 * - Uses onNavigate callback for internal navigation (clicking items)
 */
export const ListDetailsContent: React.FC<ListDetailsContentProps> = ({
  listId,
  isInDrawer = false,
  scrollContainerRef,
  // onBack - Drawer handles back navigation via header, not used here
  onNavigate,
}) => {
  const { user } = useAuth();

  // Use the GraphQL-enabled hook for list data
  const {
    list,
    items,
    pagination,
    loading,
    itemsLoading,
    error,
    fetchItems,
    refresh,
    currentPage,
  } = useListItems({ listId });

  // Pin state
  const [isPinned, setIsPinned] = useState(false);
  const [isPinLoading, setIsPinLoading] = useState(false);

  useEffect(() => {
    if (list) {
      setIsPinned(list.is_pinned);
    }
  }, [list]);

  const handleTogglePin = async () => {
    if (!list || isPinLoading) return;

    setIsPinLoading(true);
    try {
      const result = await api.toggleListPin(list.id, !isPinned);
      setIsPinned(result.is_pinned);
    } catch (err) {
      console.error('Failed to toggle pin status:', err);
    } finally {
      setIsPinLoading(false);
    }
  };

  // Overflow menu state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const handleSyncList = async () => {
    if (!list || isSyncing) return;

    setIsSyncing(true);
    setIsMenuOpen(false);
    try {
      await api.syncList(list.id);
      // Force refresh via REST API to get fresh data
      await refresh();
    } catch (err) {
      console.error('Failed to sync list:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  // Infinite scroll trigger ref
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // Infinite scroll with intersection observer
  useEffect(() => {
    if (!loadMoreRef.current || itemsLoading || !pagination?.has_next) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry.isIntersecting && !itemsLoading && pagination?.has_next) {
          fetchItems(currentPage + 1);
        }
      },
      {
        threshold: 0.1,
        rootMargin: '100px',
        // Use the scroll container if in drawer mode
        root: isInDrawer && scrollContainerRef?.current ? scrollContainerRef.current : null,
      }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }

    return () => {
      observer.disconnect();
    };
  }, [itemsLoading, pagination?.has_next, currentPage, fetchItems, isInDrawer, scrollContainerRef]);

  const handleItemClick = (item: ListItem) => {
    // Validate item data before navigation
    if (!item || !item.id || typeof item.id !== 'number' || item.id <= 0) {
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
      } as TVShow;

      if (onNavigate) {
        onNavigate('tvshow', item.id, tvShow);
      }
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

      if (onNavigate) {
        onNavigate('movie', item.id, movie);
      }
    }
  };

  const formatLastSynced = (dateString: string | null | undefined): string => {
    if (!dateString) return 'Never synced';
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));

    if (diffInHours < 1) return 'Just synced';
    if (diffInHours < 24) return `${diffInHours} hours ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays === 1) return '1 day ago';
    if (diffInDays < 7) return `${diffInDays} days ago`;
    return date.toLocaleDateString();
  };

  if (loading) {
    return (
      <div className={`px-4 py-6 ${isInDrawer ? 'pt-16' : ''}`}>
        <div className="animate-pulse">
          <div className="h-6 bg-plex-gray rounded w-32 mb-4"></div>
          <div className="h-8 bg-plex-gray rounded w-3/4 mb-2"></div>
          <div className="h-4 bg-plex-gray rounded w-1/2 mb-8"></div>
          <div className="grid grid-cols-3 gap-2">
            {[...Array(9)].map((_, i) => (
              <div key={i} className="aspect-[2/3] bg-plex-gray rounded-lg"></div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error || !list) {
    return (
      <div className={`px-4 py-6 ${isInDrawer ? 'pt-16' : ''}`}>
        <div className="text-center py-16">
          <div className="bg-red-900/20 border border-red-700/30 rounded-lg p-6">
            <p className="text-red-400 mb-4">{error || 'List not found'}</p>
          </div>
        </div>
      </div>
    );
  }

  const IconComponent = categoryIcons[list.category] || List;
  const categoryColorClass = categoryColors[list.category] || 'bg-gray-600/20 border-gray-600/30 text-gray-400';

  return (
    <div className="min-h-full bg-plex-black">
      {/* Header */}
      <div className={`px-4 py-6 border-b border-white/10 ${isInDrawer ? 'pt-16' : ''}`}>
        <div className="flex items-start space-x-3">
          <div className={`p-2 rounded-lg ${categoryColorClass}`}>
            <IconComponent className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold text-white mb-1">{list.name}</h1>
            {list.description && (
              <p className="text-sm text-gray-300 mb-2 line-clamp-2">{list.description}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-400">
              <span>
                {list.media_type === 'tv'
                  ? `${list.tv_count || 0} TV shows`
                  : list.media_type === 'mixed'
                    ? `${list.movie_count || 0} movies, ${list.tv_count || 0} TV shows`
                    : `${list.movie_count || 0} movies`
                }
              </span>
              <span>•</span>
              <span className="flex items-center gap-1.5">
                {isSyncing ? (
                  <>
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    Syncing...
                  </>
                ) : (
                  <>Synced: {formatLastSynced(list.last_synced)}</>
                )}
              </span>
            </div>
          </div>
          {user?.isAdmin && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={handleTogglePin}
                disabled={isPinLoading}
                className={`p-2 rounded-lg transition-colors ${
                  isPinned
                    ? 'bg-plex-orange/20 text-plex-orange border border-plex-orange/50'
                    : 'bg-plex-gray/20 text-gray-400 border border-plex-gray/30'
                } ${isPinLoading ? 'opacity-50 cursor-not-allowed' : ''}`}
                title={isPinned ? 'Unpin from Discover' : 'Pin to Discover'}
              >
                {isPinned ? (
                  <PinFilled className="w-5 h-5" />
                ) : (
                  <Pin className="w-5 h-5" />
                )}
              </button>
              <button
                onClick={() => setIsMenuOpen(true)}
                className="p-2 rounded-lg bg-plex-gray/20 text-gray-400 border border-plex-gray/30 transition-colors"
                title="More actions"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Items Grid */}
      <div className="px-4 py-4">
        {items.length === 0 && !itemsLoading ? (
          <Card className="text-center py-16">
            <List className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-300 mb-2">No items found in this list</p>
            <p className="text-sm text-gray-400">
              This list may need to be synced or may be empty.
            </p>
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 mb-4">
              {items.map((item, index) => (
                <div key={`${item.media_type}-${item.id}-${index}`} className="relative">
                  {item.media_type === 'tv' ? (
                    <TVShowCard
                      tvShow={{
                        ...item,
                        name: item.name || item.title || '',
                        first_air_date: item.first_air_date || item.release_date || ''
                      } as TVShow}
                      onClick={() => handleItemClick(item)}
                      listPosition={item.list_position}
                    />
                  ) : (
                    <MovieCard
                      movie={item as Movie}
                      onClick={() => handleItemClick(item)}
                      showGenres={false}
                      showRating={true}
                      listPosition={item.list_position}
                      hideRequestButton={true}
                    />
                  )}
                </div>
              ))}
            </div>

            {/* Infinite scroll trigger and loading indicator */}
            {pagination?.has_next && (
              <div ref={loadMoreRef} className="text-center py-8">
                {itemsLoading && (
                  <div className="flex items-center justify-center space-x-2 text-gray-400">
                    <RefreshCw className="w-5 h-5 animate-spin" />
                    <span>Loading more items...</span>
                  </div>
                )}
              </div>
            )}

            {/* Final pagination info */}
            {pagination && !pagination.has_next && items.length > 0 && (
              <div className="text-center mt-4 pb-4 text-sm text-gray-400">
                Showing all {pagination.total_count} items
              </div>
            )}
          </>
        )}
      </div>

      {/* Admin overflow menu */}
      {user?.isAdmin && (
        <BottomDrawer
          isOpen={isMenuOpen}
          onClose={() => setIsMenuOpen(false)}
          title="Actions"
          zIndex={520}
          backdropZIndex={510}
        >
          <button
            onClick={handleSyncList}
            disabled={isSyncing}
            className="w-full flex items-center gap-3 px-3 py-3 rounded-lg text-left text-white hover:bg-white/10 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-5 h-5 text-gray-400 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Collection'}</span>
          </button>
        </BottomDrawer>
      )}
    </div>
  );
};

ListDetailsContent.displayName = 'ListDetailsContent';
