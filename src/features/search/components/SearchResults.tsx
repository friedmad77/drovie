import React, { useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, Loader2 } from '../../../shared/components/ui/icons';
import { MovieCard } from '../../movies/components/MovieCard';
import { TVShowCard } from '../../tv-shows/components/TVShowCard';
import { PersonSearchCard } from './PersonSearchCard';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { MovieSkeletonGrid } from '../../../shared/components/ui/MovieCardSkeleton';
import { Movie, TVShow, PersonSearchResult } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';

interface SearchResultsProps {
  searchField: 'movie' | 'person' | 'company' | 'tv';
  movies: Movie[];
  tvShows: TVShow[];
  people: PersonSearchResult[];
  loading: boolean;
  loadingMore: boolean;
  hasSearched: boolean;
  totalResults: number;
  error: string | null;
  skeletonCount: number;
  isProgressiveLoading: boolean;
  onCardClick: (movie: Movie) => void;
  onTVShowClick: (tvShow: TVShow) => void;
  onPersonClick: (person: PersonSearchResult) => void;
  onRequestMovie: (movie: Movie) => Promise<void>;
  onCancelRequest: (movie: Movie) => Promise<void>;
}

export const SearchResults: React.FC<SearchResultsProps> = ({
  searchField,
  movies,
  tvShows,
  people,
  loading,
  loadingMore,
  hasSearched,
  totalResults,
  error,
  skeletonCount,
  isProgressiveLoading,
  onCardClick,
  onTVShowClick,
  onPersonClick,
  onRequestMovie,
  onCancelRequest
}) => {
  const { sectionRef } = useSectionDetection('search-results');
  const [playerTVShow, setPlayerTVShow] = useState<TVShow | null>(null);

  const handlePlayClick = useCallback((tvShow: TVShow) => {
    if (tvShow.plexRatingKey) {
      setPlayerTVShow(tvShow);
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerTVShow(null);
  }, []);

  // Show skeleton loaders during initial search or progressive loading
  // BUT not if we've already searched and found no results
  if ((loading && !loadingMore && !hasSearched) || (isProgressiveLoading && skeletonCount > 0 && totalResults > 0)) {
    return (
      <div ref={sectionRef} className="space-y-6">
        {/* Section Header */}
        <div className="flex items-center space-x-3 py-4">
          <div className="flex items-center space-x-2">
            <Search className="h-6 w-6 text-plex-orange" />
            <h3 className="text-2xl font-bold text-white">Search Results</h3>
            <div className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-sm font-medium">
              <Loader2 className="h-4 w-4 animate-spin inline mr-1" />
              Loading...
            </div>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

        {/* Skeleton Grid */}
        <MovieSkeletonGrid count={skeletonCount || 20} gridClassName="responsive-media-grid-compact" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-12">
        <div className="bg-red-900/20 border border-red-500/30 rounded-lg p-6 max-w-md mx-auto">
          <p className="text-red-400 mb-2">Search Error</p>
          <p className="text-gray-300 text-sm">{error}</p>
        </div>
      </div>
    );
  }

  if (!hasSearched) {
    return null;
  }

  if (totalResults === 0) {
    return (
      <div className="text-center py-12">
        <div className="bg-gray-800/50 rounded-lg p-8 max-w-md mx-auto">
          <Search className="h-12 w-12 text-gray-500 mx-auto mb-4" />
          <h3 className="text-xl font-semibold text-white mb-2">No Results Found</h3>
          <p className="text-gray-400">
            {searchField === 'tv' 
              ? "Try searching for different TV show titles or adjusting your filters."
              : searchField === 'person'
              ? "Try searching for different actor, director, or crew member names."
              : searchField === 'company'
              ? "Try searching for different production company names."
              : "Try searching for different movie titles or adjusting your filters."
            }
          </p>
        </div>
      </div>
    );
  }

  return (
    <div ref={sectionRef} className="space-y-6">
      {/* Section Header */}
      <div className="flex items-center space-x-3 py-4">
        <div className="flex items-center space-x-2">
          <Search className="h-6 w-6 text-plex-orange" />
          <h3 className="text-2xl font-bold text-white">Search Results</h3>
          <span className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-sm font-medium">
            {totalResults.toLocaleString()}
          </span>
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>

      {/* Results Grid */}
      {searchField === 'tv' ? (
        // TV Shows Grid
        <div className="responsive-media-grid-compact">
          {tvShows.map((tvShow, index) => (
            <TVShowCard
              key={`tvshow-${tvShow.id}-${index}`}
              tvShow={tvShow}
              onClick={() => onTVShowClick(tvShow)}
              showPlayButton={true}
              onPlayClick={handlePlayClick}
            />
          ))}

          {/* Show skeletons for remaining items during progressive loading */}
          {isProgressiveLoading && skeletonCount > tvShows.length && (
            <>
              {Array.from({ length: skeletonCount - tvShows.length }, (_, index) => (
                <div key={`skeleton-loading-tv-${tvShows.length + index}`} className="group flex flex-col">
                  {/* Poster skeleton */}
                  <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark">
                    <div className="aspect-[2/3] relative overflow-hidden bg-gray-700 animate-pulse">
                      <div className="w-full h-full bg-gradient-to-br from-gray-700 to-gray-800"></div>
                      <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent"></div>
                    </div>
                  </div>
                  {/* Details skeleton */}
                  <div className="pt-2 space-y-1">
                    <div className="h-4 bg-gray-700 rounded animate-pulse"></div>
                    <div className="flex items-center space-x-2">
                      <div className="h-3 w-12 bg-gray-700 rounded animate-pulse"></div>
                      <div className="h-3 w-1 bg-gray-700 rounded animate-pulse"></div>
                      <div className="h-3 w-8 bg-gray-700 rounded animate-pulse"></div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <div className="h-3 w-16 bg-gray-700 rounded animate-pulse"></div>
                      <div className="h-3 w-12 bg-gray-700 rounded animate-pulse"></div>
                    </div>
                  </div>
                  {/* Button skeleton */}
                  <div className="mt-2">
                    <div className="h-8 bg-gray-700 rounded animate-pulse"></div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      ) : searchField === 'person' ? (
        // People Grid
        <div className="responsive-media-grid-compact">
          {people.map((person, index) => (
            <PersonSearchCard
              key={`person-${person.id}-${index}`}
              person={person}
              onClick={() => onPersonClick(person)}
            />
          ))}

          {/* Show skeletons for remaining items during progressive loading */}
          {isProgressiveLoading && skeletonCount > people.length && (
            <>
              {Array.from({ length: skeletonCount - people.length }, (_, index) => (
                <div key={`skeleton-loading-person-${people.length + index}`} className="group flex flex-col">
                  {/* Profile photo skeleton */}
                  <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark">
                    <div className="aspect-[2/3] relative overflow-hidden bg-gray-700 animate-pulse">
                      <div className="w-full h-full bg-gradient-to-br from-gray-700 to-gray-800"></div>
                      <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent"></div>
                    </div>
                  </div>
                  {/* Details skeleton */}
                  <div className="pt-2 space-y-1">
                    <div className="h-4 bg-gray-700 rounded animate-pulse"></div>
                    <div className="h-3 w-24 bg-gray-700 rounded animate-pulse"></div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      ) : (
        // Movies Grid
        <div className="responsive-media-grid-compact">
          {movies.map((movie, index) => (
            <MovieCard
              key={`movie-${movie.id}-${index}`}
              movie={movie}
              onClick={() => onCardClick(movie)}
              onRequestMovie={() => onRequestMovie(movie)}
              onCancelRequest={() => onCancelRequest(movie)}
              preferRottenTomatoesLeft={true}
              hideRequestButton={true}
            />
          ))}
          
          {/* Show skeletons for remaining items during progressive loading */}
          {isProgressiveLoading && skeletonCount > movies.length && (
            <>
              {Array.from({ length: skeletonCount - movies.length }, (_, index) => (
                <div key={`skeleton-loading-${movies.length + index}`} className="group flex flex-col">
                  {/* Poster skeleton */}
                  <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark">
                    <div className="aspect-[2/3] relative overflow-hidden bg-gray-700 animate-pulse">
                      <div className="w-full h-full bg-gradient-to-br from-gray-700 to-gray-800"></div>
                      <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent"></div>
                    </div>
                  </div>
                  {/* Details skeleton */}
                  <div className="pt-2 space-y-1">
                    <div className="h-4 bg-gray-700 rounded animate-pulse"></div>
                    <div className="flex items-center space-x-2">
                      <div className="h-3 w-12 bg-gray-700 rounded animate-pulse"></div>
                      <div className="h-3 w-1 bg-gray-700 rounded animate-pulse"></div>
                      <div className="h-3 w-8 bg-gray-700 rounded animate-pulse"></div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <div className="h-3 w-16 bg-gray-700 rounded animate-pulse"></div>
                      <div className="h-3 w-12 bg-gray-700 rounded animate-pulse"></div>
                    </div>
                  </div>
                  {/* Button skeleton */}
                  <div className="mt-2">
                    <div className="h-8 bg-gray-700 rounded animate-pulse"></div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
      
      {/* Loading More indicator */}
      {loadingMore && (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-plex-orange" />
          <span className="ml-2 text-gray-300">
            Loading more {searchField === 'tv' ? 'TV shows' : searchField === 'person' ? 'people' : 'movies'}...
          </span>
        </div>
      )}

      {/* Plex Player Modal for TV Shows */}
      {playerTVShow && playerTVShow.plexRatingKey && createPortal(
        <PlexPlayerModal
          isOpen={true}
          onClose={handlePlayerClose}
          ratingKey={playerTVShow.plexRatingKey}
          title={playerTVShow.name}
          year={playerTVShow.first_air_date ? new Date(playerTVShow.first_air_date).getFullYear() : undefined}
        />,
        document.body
      )}
    </div>
  );
};