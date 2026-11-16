import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../../shared/utils/api';
import { MovieCard } from '../../movies/components/MovieCard';
import { TVShowCard } from '../../tv-shows/components/TVShowCard';
import { Button } from '../../../shared/components/ui/Button';
import { Card } from '../../../shared/components/ui/Card';
import { List, Trophy, Calendar, Film, RefreshCw, Pin, PinFilled } from '../../../shared/components/ui/icons';
import { Movie } from '../../../shared/types';
import { TVShow } from '../../tv-shows/types';
import { useSidebarLayout } from '../../../shared/hooks/useSidebarLayout';
import { useAuth } from '../../authentication/AuthContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { useListItems, ListItem } from '../../lists/hooks/useListItems';
import { EmptyState } from '../../../shared/components/ui/EmptyState';

const categoryIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  'awards': Trophy,
  'decades': Calendar,
  'festivals': Film,
  'collections': List,
};

export const ListDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { navigateToMovie, navigateToTVShow } = useDetailsNavigation();

  // Use the GraphQL-enabled hook for list data
  const {
    list,
    items,
    pagination,
    loading,
    itemsLoading,
    error,
    fetchItems,
    currentPage,
  } = useListItems({ listId: parseInt(id!) });

  // Pin state (still uses REST API for mutations)
  const [isPinned, setIsPinned] = useState(false);
  const [isPinLoading, setIsPinLoading] = useState(false);

  // Sync pin state when list data loads
  useEffect(() => {
    if (list) {
      setIsPinned(list.is_pinned);
    }
  }, [list]);

  // Sticky header state
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  // Infinite scroll state
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // Sidebar-aware positioning for sticky header
  const { fixedWithRightStyle } = useSidebarLayout();

  // Sticky header scroll detection
  const handleScroll = useCallback(() => {
    if (!headerRef.current) return;

    const headerRect = headerRef.current.getBoundingClientRect();
    const scrollThreshold = headerRect.bottom;

    setShowStickyHeader(scrollThreshold < 80); // Show when header scrolls past 80px (site header height + some padding)
  }, []);

  useEffect(() => {
    window.addEventListener('scroll', handleScroll);
    handleScroll(); // Check initial state

    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [handleScroll]);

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
        rootMargin: '100px' // Start loading when element is 100px away from viewport
      }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }

    return () => {
      observer.disconnect();
    };
  }, [itemsLoading, pagination?.has_next, currentPage, fetchItems]);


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

      // Uses full page on desktop, details drawer on mobile/tablet
      navigateToTVShow({ tvShow, context: 'list' });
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

      // Uses full page on desktop, details drawer on mobile/tablet
      navigateToMovie({ movie, context: 'list' });
    }
  };

  const formatLastSynced = (dateString: string | null): string => {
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

  if (loading) {
    return (
      <div className="w-full px-4 sm:px-6 lg:px-8 pb-32 sm:pb-8" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}>
          <div className="animate-pulse">
            <div className="h-6 bg-plex-gray rounded w-32 mb-4"></div>
            <div className="h-8 bg-plex-gray rounded w-3/4 sm:w-96 mb-2"></div>
            <div className="h-4 bg-plex-gray rounded w-1/2 sm:w-64 mb-8"></div>
            <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-9 gap-2 sm:gap-4">
              {[...Array(12)].map((_, i) => (
                <div key={i} className="aspect-[2/3] bg-plex-gray rounded-lg"></div>
              ))}
            </div>
          </div>
      </div>
    );
  }

  if (error || !list) {
    return (
      <div className="w-full px-4 sm:px-6 lg:px-8 pb-32 sm:pb-8" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}>
          <div className="text-center py-16">
            <div className="bg-red-900/20 border border-red-700/30 rounded-lg p-6 max-w-md mx-auto">
              <p className="text-red-400 mb-4">{error || 'List not found'}</p>
              <Button onClick={() => window.location.reload()} className="bg-red-600 hover:bg-red-700">
                Try Again
              </Button>
            </div>
          </div>
      </div>
    );
  }

  const IconComponent = list ? (categoryIcons[list.category] || List) : List;

  return (
    <div>
      {/* Sticky Header */}
      <div
        className={`fixed top-[var(--app-header-offset)] z-[100] bg-white/5 backdrop-blur-xl border-b border-white/10 shadow-lg transition-all duration-300 ${
          showStickyHeader ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0'
        }`}
        style={fixedWithRightStyle}
      >
        <div className="w-full px-4 sm:px-6 lg:px-8 py-3">
          <div className="flex items-center space-x-4">
            {/* List Icon */}
            {list && (
              <>
                <div className="bg-plex-gray/20 border border-plex-gray/30 p-2 rounded-lg">
                  <IconComponent className="w-5 h-5 text-gray-300" />
                </div>
                
                {/* List Info */}
                <div className="flex-1 min-w-0">
                  <h1 className="text-lg font-bold text-white truncate">{list.name}</h1>
                  <div className="flex items-center space-x-2 text-xs text-gray-400">
                    <span>
                      {list.media_type === 'tv'
                        ? `${list.tv_count} TV shows`
                        : list.media_type === 'mixed'
                          ? `${list.movie_count} movies, ${list.tv_count} TV shows`
                          : `${list.movie_count} movies`
                      }
                    </span>
                    <span>•</span>
                    <span>Last synced: {formatLastSynced(list.last_synced)}</span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="w-full px-4 sm:px-6 lg:px-8 pb-32 sm:pb-8" style={{ paddingTop: 'calc(var(--app-header-offset) + 1rem)' }}>
        {/* Header */}
        <div ref={headerRef} className="mb-8">
          <div className="flex items-start justify-between">
            <div className="flex items-start">
              <div className="hidden sm:block bg-plex-gray/20 border border-plex-gray/30 p-2 sm:p-3 rounded-lg mr-3 sm:mr-4">
                <IconComponent className="w-5 h-5 sm:w-6 sm:h-6 text-gray-300" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-3xl font-bold text-white mb-1 sm:mb-2">{list.name}</h1>
                {list.description && (
                  <p className="text-sm sm:text-base text-gray-300 mb-1 sm:mb-2 line-clamp-2 sm:line-clamp-none">{list.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-gray-400">
                  <span>
                    {list.media_type === 'tv'
                      ? `${list.tv_count} TV shows`
                      : list.media_type === 'mixed'
                        ? `${list.movie_count} movies, ${list.tv_count} TV shows`
                        : `${list.movie_count} movies`
                    }
                  </span>
                  <span>•</span>
                  <span>Last synced: {formatLastSynced(list.last_synced)}</span>
                </div>
              </div>
            </div>

            {/* Pin button (admin only) */}
            {user?.isAdmin && (
              <button
                onClick={handleTogglePin}
                disabled={isPinLoading}
                className={`flex-shrink-0 ml-4 p-2 rounded-lg transition-colors ${
                  isPinned
                    ? 'bg-plex-orange/20 text-plex-orange border border-plex-orange/50 hover:bg-plex-orange/30'
                    : 'bg-plex-gray/20 text-gray-400 border border-plex-gray/30 hover:bg-plex-gray/30 hover:text-gray-300'
                } ${isPinLoading ? 'opacity-50 cursor-not-allowed' : ''}`}
                title={isPinned ? 'Unpin from Discover' : 'Pin to Discover'}
              >
                {isPinned ? (
                  <PinFilled className="w-5 h-5" />
                ) : (
                  <Pin className="w-5 h-5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Items Grid */}
        {items.length === 0 && !itemsLoading ? (
          <Card>
            <EmptyState
              icon={List}
              className="py-16"
              message="This collection is empty. It may not have synced yet."
              action={{ label: 'Back to collections', to: '/list' }}
            />
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-9 gap-2 sm:gap-4 mb-8">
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
            {pagination && !pagination.has_next && (
              <div className="text-center mt-4 text-sm text-gray-400">
                Loaded all {pagination.total_count} items
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};