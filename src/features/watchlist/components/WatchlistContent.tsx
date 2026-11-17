import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Bookmark, MovieIcon, TVIcon, LayoutGrid, Loader2, TMDBIcon } from '../../../shared/components/ui/icons';
import { FadeInPoster } from '../../../shared/components/ui/FadeInPoster';
import { PlexAvailabilityBadge, EarmarkWanted } from '../../../shared/components/ui/PlexAvailabilityBadge';
import { MovieStatusBadge } from '../../../shared/components/ui/MovieStatusBadge';
import { useAuth } from '../../authentication/AuthContext';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useEagerCachedEnrichment } from '../../../shared/hooks/useEagerCachedEnrichment';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { Movie, TVShow } from '../../../shared/types';
import { formatTmdbRatingAsPercentage, isValidTmdbRating } from '../../../shared/utils/ratingUtils';

interface WatchlistItem {
  id: number;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  vote_average: number;
  genre_ids: number[];
  popularity: number;
  contentType: string;
  plexRatingKey: string;
}

type FilterType = 'all' | 'movie' | 'show';

export interface WatchlistFilterState {
  filter: FilterType;
  total: number;
  filteredCount: number;
  onFilterChange: (type: FilterType) => void;
}

const PAGE_SIZE = 20;

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('authToken');
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
  };
}

/** Card component per watchlist item - enables hook-based enrichment */
const WatchlistCard: React.FC<{
  item: WatchlistItem;
  onClick: (item: WatchlistItem) => void;
  compact?: boolean;
}> = ({ item, onClick, compact = false }) => {
  const { getMovieRequestStatus, getMovieReadySources } = useRequests();

  // Convert to Movie shape for enrichment - memoize to avoid infinite re-render loop
  const movieForEnrichment = useMemo<Movie>(() => ({
    id: item.id,
    title: item.title,
    overview: item.overview,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    release_date: item.release_date,
    vote_average: item.vote_average,
    genre_ids: item.genre_ids,
    popularity: item.popularity,
  } as Movie), [item.id, item.title, item.overview, item.poster_path, item.backdrop_path, item.release_date, item.vote_average, item.genre_ids, item.popularity]);

  const isMovie = item.contentType === 'movie';
  const { enrichedMovie, elementRef } = useEagerCachedEnrichment(
    isMovie ? movieForEnrichment : movieForEnrichment,
    false // lazy load via intersection observer
  );

  const requestStatus = isMovie ? getMovieRequestStatus(item.id) : null;
  const readySources = isMovie ? getMovieReadySources(item.id) : null;
  const isAvailable = isMovie ? !!enrichedMovie.isAvailableOnPlex : false;

  return (
    <div
      ref={elementRef}
      className={`group cursor-pointer ${compact ? 'w-full min-w-0' : 'w-36 sm:w-44'}`}
      onClick={() => onClick(item)}
    >
      {/* Poster */}
      <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark lg:hover:outline lg:hover:outline-2 lg:hover:outline-plex-orange lg:hover:shadow-plex-orange/20 transition-all duration-200">
        <FadeInPoster
          posterPath={item.poster_path}
          alt={item.title}
          className="w-full aspect-[2/3] object-contain"
          fallbackClassName="w-full aspect-[2/3] bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center"
        />

        {/* On Plex earmark badge */}
        <PlexAvailabilityBadge
          variant="earmark"
          isAvailableOnPlex={isAvailable}
          isManualOverride={enrichedMovie.isManualOverride}
        />

        {/* Wanted earmark badge */}
        {requestStatus === 'wanted' && !isAvailable && (
          <EarmarkWanted torrentCount={readySources?.count} healthScore={readySources?.healthScore} />
        )}

        {/* Status badges */}
        <div className={`absolute ${compact ? 'top-1 right-1' : 'top-2 right-2'} z-10 flex flex-row items-center gap-2`}>
          <MovieStatusBadge
            status={requestStatus === 'wanted' ? null : requestStatus}
            isAvailableOnPlex={isAvailable}
          />
        </div>
      </div>

      {/* Details below poster */}
      <div className={`${compact ? 'pt-1.5 space-y-0.5' : 'pt-2 space-y-1'}`}>
        <h3 className={`text-white font-medium truncate ${compact ? 'text-xs' : 'text-sm'}`} title={item.title}>
          {item.title}
        </h3>
        <div className={`flex items-center space-x-2 text-gray-400 ${compact ? 'text-[10px]' : 'text-xs'}`}>
          {item.release_date && (
            <span>{new Date(item.release_date).getFullYear()}</span>
          )}
          {item.release_date && item.contentType === 'show' && <span>•</span>}
          {item.contentType === 'show' && (
            <span>TV Show</span>
          )}
        </div>
        {!compact && isValidTmdbRating(item.vote_average) && (
          <div className="flex items-center space-x-1 text-xs">
            <TMDBIcon className="h-6 w-6" />
            <span className="text-white">{formatTmdbRatingAsPercentage(item.vote_average)}</span>
          </div>
        )}
      </div>
    </div>
  );
};

interface WatchlistContentProps {
  onMovieClick?: (movie: Movie) => void;
  onTVShowClick?: (tvShow: TVShow) => void;
  compact?: boolean;
  stickyFilters?: boolean;
  refreshKey?: number;
  onFiltersReady?: (state: WatchlistFilterState) => void;
  onVisibilityChange?: (isBehindHeader: boolean) => void;
}

export const WatchlistContent: React.FC<WatchlistContentProps> = ({ onMovieClick, onTVShowClick, compact = false, stickyFilters = false, refreshKey = 0, onFiltersReady, onVisibilityChange }) => {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterType>('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const { user, isAuthenticated } = useAuth();
  const { navigateToMovie, navigateToTVShow } = useDetailsNavigation();
  const sentinelRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLDivElement>(null);
  const [inlineFilterOpacity, setInlineFilterOpacity] = useState(1);

  const hasPlexToken = isAuthenticated && user?.hasPlexToken;
  const hasMore = page < totalPages;

  const fetchWatchlist = useCallback(async (pageNum: number, append: boolean = false) => {
    if (!hasPlexToken) return;

    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const response = await fetch(`/api/movies/plex/watchlist?page=${pageNum}&limit=${PAGE_SIZE}`, {
        headers: getAuthHeaders()
      });
      if (!response.ok) throw new Error('Failed to fetch watchlist');
      const data = await response.json();

      // Deduplicate by contentType+id (Plex API can return duplicates)
      const seen = new Set<string>();
      const uniqueResults = (data.results || []).filter((item: WatchlistItem) => {
        const key = `${item.contentType}-${item.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      if (append) {
        setItems(prev => {
          // Deduplicate against existing items
          const existingKeys = new Set(prev.map(i => `${i.contentType}-${i.id}`));
          const newItems = uniqueResults.filter((item: WatchlistItem) => !existingKeys.has(`${item.contentType}-${item.id}`));
          return [...prev, ...newItems];
        });
      } else {
        setItems(uniqueResults);
      }
      setTotal(data.total ?? uniqueResults.length);
      setTotalPages(data.totalPages ?? 1);
      setPage(pageNum);
    } catch (err) {
      setError('Failed to load watchlist');
      console.error('[Watchlist] Error:', err);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [hasPlexToken]);

  useEffect(() => {
    fetchWatchlist(1);
  }, [fetchWatchlist]);

  // Refresh when refreshKey changes (e.g. returning from details view)
  const prevRefreshKeyRef = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey !== prevRefreshKeyRef.current) {
      prevRefreshKeyRef.current = refreshKey;
      setItems([]);
      setPage(1);
      setTotal(0);
      setTotalPages(0);
      fetchWatchlist(1);
    }
  }, [refreshKey, fetchWatchlist]);

  // Infinite scroll via IntersectionObserver
  useEffect(() => {
    if (!hasMore || loadingMore || loading) return;

    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          fetchWatchlist(page + 1, true);
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, loading, page, fetchWatchlist]);

  // Compute filtered items for use in effects and render
  const filteredItems = useMemo(() => items.filter(item => {
    if (filter === 'all') return true;
    return item.contentType === filter;
  }), [items, filter]);

  // Expose filter state to parent via callback
  useEffect(() => {
    if (onFiltersReady && !loading) {
      onFiltersReady({
        filter,
        total,
        filteredCount: filteredItems.length,
        onFilterChange: setFilter,
      });
    }
  }, [onFiltersReady, filter, total, filteredItems.length, loading]);

  // Detect when filter controls scroll behind page header + fade inline filters
  useEffect(() => {
    if (!onVisibilityChange) return;

    // Compute threshold: app header + sticky header height
    const headerOffset = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--app-header-offset')) || 64;
    const headerThreshold = headerOffset + 72;
    const fadeZone = 60; // px before threshold where fade begins

    const checkVisibility = () => {
      const trigger = filterTriggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const isBehind = rect.top <= headerThreshold;
      onVisibilityChange(isBehind);

      // Only fade inline filters when they're being scrolled into the header,
      // not when they're naturally positioned near it on page load
      if (window.scrollY < 10) {
        setInlineFilterOpacity(1);
      } else {
        const distanceFromThreshold = rect.top - headerThreshold;
        if (distanceFromThreshold <= 0) {
          setInlineFilterOpacity(0);
        } else if (distanceFromThreshold < fadeZone) {
          setInlineFilterOpacity(distanceFromThreshold / fadeZone);
        } else {
          setInlineFilterOpacity(1);
        }
      }
    };

    window.addEventListener('scroll', checkVisibility, { passive: true });
    checkVisibility();

    return () => {
      window.removeEventListener('scroll', checkVisibility);
    };
  }, [onVisibilityChange]);

  const handleRefresh = useCallback(() => {
    setItems([]);
    setPage(1);
    setTotal(0);
    setTotalPages(0);
    fetchWatchlist(1);
  }, [fetchWatchlist]);

  const handleItemClick = (item: WatchlistItem) => {
    if (item.contentType === 'show') {
      const tvShow = { id: item.id, name: item.title } as TVShow;
      if (onTVShowClick) {
        onTVShowClick(tvShow);
      } else {
        navigateToTVShow({ tvShow, context: 'home' });
      }
    } else {
      const movie = {
        id: item.id,
        title: item.title,
        overview: item.overview,
        poster_path: item.poster_path,
        backdrop_path: item.backdrop_path,
        release_date: item.release_date,
        vote_average: item.vote_average,
        genre_ids: item.genre_ids,
        popularity: item.popularity,
      } as Movie;
      if (onMovieClick) {
        onMovieClick(movie);
      } else {
        navigateToMovie({ movie, context: 'home' });
      }
    }
  };

  if (!hasPlexToken) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-gray-400">
        <Bookmark className="w-12 h-12 mb-4 opacity-50" />
        <p className="text-lg font-medium">Plex account required</p>
        <p className="text-sm mt-1">Sign in with Plex to view your watchlist</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="px-4">
        {/* Filter tabs skeleton */}
        <div className="flex gap-2 mb-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-8 w-20 bg-white/5 rounded-full animate-pulse" />
          ))}
        </div>
        {/* Card skeletons matching MovieCard style */}
        <div className={compact ? 'grid grid-cols-3 gap-2.5' : 'flex flex-wrap gap-3 sm:gap-4'}>
          {Array.from({ length: compact ? 9 : 12 }).map((_, i) => (
            <div key={i} className={compact ? 'w-full min-w-0' : 'w-36 sm:w-44'}>
              <div className="bg-plex-gray rounded-lg aspect-[2/3] mb-2 animate-pulse" />
              <div className={`bg-plex-gray rounded mb-1 animate-pulse ${compact ? 'h-3' : 'h-4'}`} />
              <div className={`bg-plex-gray rounded w-3/4 animate-pulse ${compact ? 'h-2.5' : 'h-3'}`} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-gray-400">
        <p className="text-lg font-medium">{error}</p>
        <button
          onClick={handleRefresh}
          className="mt-4 px-4 py-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors text-sm"
        >
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className={stickyFilters ? '' : 'px-4'}>
      {/* Trigger element for detecting when filters scroll behind page header */}
      {onVisibilityChange && <div ref={filterTriggerRef} className="h-0 w-full" aria-hidden="true" />}
      {/* Filter Tabs */}
      <div
        className={`flex items-center ${
          stickyFilters
            ? 'sticky top-[52px] z-20 px-4 pt-3 pb-3 bg-black/60 backdrop-blur-xl border-b border-white/10'
            : 'mb-6'
        }`}
        style={onVisibilityChange ? { opacity: inlineFilterOpacity } : undefined}
      >
        <div className="flex bg-gray-800/50 rounded-full p-1">
          <button
            onClick={() => setFilter('all')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              filter === 'all'
                ? 'bg-plex-orange text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>All</span>
          </button>
          <button
            onClick={() => setFilter('movie')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              filter === 'movie'
                ? 'bg-plex-orange text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <MovieIcon className="w-4 h-4" />
            <span>Movies</span>
          </button>
          <button
            onClick={() => setFilter('show')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              filter === 'show'
                ? 'bg-plex-orange text-white'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <TVIcon className="w-4 h-4" />
            <span>TV</span>
          </button>
        </div>
        <span className="ml-3 text-gray-500 text-sm">
          {filter === 'all'
            ? `${total} titles`
            : `${filteredItems.length} of ${total}`}
        </span>
      </div>

      {/* Items Grid */}
      <div className={stickyFilters ? 'px-4 pt-3' : ''}>
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-400">
            <Bookmark className="w-12 h-12 mb-4 opacity-50" />
            <p className="text-lg font-medium">
              {items.length === 0 ? 'Your watchlist is empty' : 'No items match this filter'}
            </p>
            <p className="text-sm mt-1">
              {items.length === 0
                ? 'Add movies and shows to your Plex watchlist to see them here'
                : 'Try a different filter'}
            </p>
          </div>
        ) : (
          <div className={compact ? 'grid grid-cols-3 gap-2.5' : 'flex flex-wrap gap-3 sm:gap-4'}>
            {filteredItems.map(item => (
              <WatchlistCard
                key={`${item.contentType}-${item.id}`}
                item={item}
                onClick={handleItemClick}
                compact={compact}
              />
            ))}
          </div>
        )}

        {/* Infinite scroll sentinel */}
        {hasMore && (
          <div ref={sentinelRef} className="flex justify-center py-6">
            {loadingMore && (
              <Loader2 className="w-6 h-6 text-gray-400 animate-spin" />
            )}
          </div>
        )}

      </div>
    </div>
  );
};
