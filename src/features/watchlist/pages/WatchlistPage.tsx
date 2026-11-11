import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bookmark, LayoutGrid, MovieIcon, TVIcon } from '../../../shared/components/ui/icons';
import { WatchlistContent, WatchlistFilterState } from '../components/WatchlistContent';

const WatchlistPage: React.FC = () => {
  const [isStuck, setIsStuck] = useState(false);
  const [isFiltersBehindHeader, setIsFiltersBehindHeader] = useState(false);
  const [filterState, setFilterState] = useState<WatchlistFilterState | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    // Account for app header offset so glass effect triggers exactly when header sticks
    const headerOffset = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--app-header-offset')) || 0;

    const observer = new IntersectionObserver(
      ([entry]) => setIsStuck(!entry.isIntersecting),
      { threshold: 0, rootMargin: `-${headerOffset}px 0px 0px 0px` }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  const handleFiltersReady = useCallback((state: WatchlistFilterState) => {
    setFilterState(state);
  }, []);

  const handleVisibilityChange = useCallback((isBehind: boolean) => {
    setIsFiltersBehindHeader(isBehind);
  }, []);

  return (
    <div>
      <div style={{ paddingTop: 'var(--app-header-offset)' }}>
        {/* Sentinel to detect when header becomes sticky */}
        <div ref={sentinelRef} className="hidden lg:block h-0" />
        {/* Header - desktop only, sticky below app header */}
        <div
          className={`hidden lg:flex flex-col px-4 py-2 sticky z-20 transition-colors duration-200 ${
            isStuck
              ? 'bg-black/60 backdrop-blur-xl border-b border-white/10'
              : ''
          }`}
          style={{ top: 'var(--app-header-offset)' }}
        >
          {/* Title & controls - fixed height container to prevent threshold oscillation */}
          <div className="h-[4.5rem] flex flex-col">
            {/* Title row - slides up via padding, shrinks text like filmography header */}
            <div className={`flex items-center gap-3 transition-all duration-300 ease-out ${
              isFiltersBehindHeader ? 'pt-1' : 'pt-5'
            }`}>
              <Bookmark className={`text-plex-orange transition-all duration-300 ${
                isFiltersBehindHeader ? 'w-4 h-4' : 'w-5 h-5'
              }`} />
              <h1
                className={`font-bold text-white truncate transition-all duration-300 ${
                  isFiltersBehindHeader ? 'text-base' : 'text-2xl'
                }`}
              >
                Your Plex watchlist
              </h1>
            </div>

            {/* Filter controls - expand from hidden like filmography header */}
            {filterState && (
              <div
                className={`flex items-center mt-1 transition-all duration-300 ease-out overflow-hidden ${
                  isFiltersBehindHeader
                    ? 'opacity-100 max-h-10'
                    : 'opacity-0 max-h-0 pointer-events-none'
                }`}
              >
                <div className="flex bg-gray-800/50 rounded-full p-0.5 mr-3">
                  <button
                    onClick={() => filterState.onFilterChange('all')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                      filterState.filter === 'all'
                        ? 'bg-plex-orange text-white'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3 h-3" />
                    <span>All</span>
                  </button>
                  <button
                    onClick={() => filterState.onFilterChange('movie')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                      filterState.filter === 'movie'
                        ? 'bg-plex-orange text-white'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    <MovieIcon className="w-3 h-3" />
                    <span>Movies</span>
                  </button>
                  <button
                    onClick={() => filterState.onFilterChange('show')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition-colors ${
                      filterState.filter === 'show'
                        ? 'bg-plex-orange text-white'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    <TVIcon className="w-3 h-3" />
                    <span>TV</span>
                  </button>
                </div>
                <span className="text-xs text-gray-500 whitespace-nowrap">
                  {filterState.filter === 'all'
                    ? `${filterState.total} titles`
                    : `${filterState.filteredCount} of ${filterState.total}`}
                </span>
              </div>
            )}
          </div>
        </div>

        <WatchlistContent
          onFiltersReady={handleFiltersReady}
          onVisibilityChange={handleVisibilityChange}
        />
      </div>
    </div>
  );
};

export default WatchlistPage;
