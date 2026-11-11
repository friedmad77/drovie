import React, { useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Movie, TVShow, PersonSearchResult } from '../../../shared/types';
import { MovieCard } from '../../movies/components/MovieCard';
import { TVShowCard } from '../../tv-shows/components/TVShowCard';
import { PersonSearchCard } from './PersonSearchCard';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { useRequests } from '../../../shared/contexts/RequestContext';
import { useUI } from '../../../shared/contexts/UIContext';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { Search, Loader2 } from '../../../shared/components/ui/icons';

export interface SearchResultsData {
  movies: Movie[];
  tvShows: TVShow[];
  people: PersonSearchResult[];
  loading: boolean;
  error: string | null;
  loadingMore: boolean;
  totalResults: number;
  hasSearched: boolean;
  searchQuery?: string;
  searchField: 'movie' | 'person' | 'company' | 'tv';
  handleCardClick: (movie: Movie) => void;
  handleTVShowClick: (tvShow: TVShow) => void;
  handlePersonClick: (person: PersonSearchResult) => void;
}

interface SearchResultsRendererProps {
  searchResults: SearchResultsData;
}

export const SearchResultsRenderer: React.FC<SearchResultsRendererProps> = ({ searchResults }) => {
  const { movies, tvShows, people, loading, error, loadingMore, hasSearched, handleCardClick, handleTVShowClick, handlePersonClick } = searchResults;
  const { sectionRef } = useSectionDetection('search-results');
  const { addRequestWithAvailability, deleteRequest, requests } = useRequests();
  const [playerTVShow, setPlayerTVShow] = useState<TVShow | null>(null);

  const { modals: { openProcessingModal, updateProcessingModal } } = useUI();

  const handleRequestMovie = useCallback(async (movie: Movie) => {

    // Initialize processing modal
    openProcessingModal(
      movie.title,
      movie.poster_path && movie.poster_path !== 'undefined' ? movie.poster_path : undefined
    );
    updateProcessingModal({
      steps: [
        { id: 'create', label: 'Creating request...', status: 'pending' },
        { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
      ],
      torrentAvailability: undefined,
      isComplete: false
    });

    try {
      await addRequestWithAvailability(
        movie,
        undefined, // no notes from search
        (step: string, data?: unknown) => {
          if (step === 'creating') {
            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'processing' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
              ]
            });
          } else if (step === 'checking-availability') {
            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'completed' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'processing' }
              ]
            });
          } else if (step === 'completed') {
            const result = data as { count?: number; healthScore?: number; bestQuality?: string | null; bestSeeders?: number };
            const torrentResult = result ? {
              count: result.count || 0,
              healthScore: result.healthScore || 0,
              bestQuality: result.bestQuality || null,
              bestSeeders: result.bestSeeders || 0
            } : undefined;

            updateProcessingModal({
              steps: [
                { id: 'create', label: 'Creating request...', status: 'completed' },
                { id: 'availability', label: 'Checking torrent availability...', status: 'completed' }
              ],
              torrentAvailability: torrentResult,
              isComplete: true
            });
          }
        }
      );
    } catch (error) {
      console.error('Failed to request movie:', error);
      updateProcessingModal({
        steps: [
          { id: 'create', label: 'Creating request...', status: 'error', errorMessage: 'Request failed' },
          { id: 'availability', label: 'Checking torrent availability...', status: 'pending' }
        ],
        isComplete: true
      });
    }
  }, [addRequestWithAvailability, openProcessingModal, updateProcessingModal]);

  const handleCancelRequest = useCallback(async (movie: Movie) => {
    try {
      // Find the request for this movie
      const movieRequest = requests.find(request =>
        request.movie.id === movie.id && request.status !== 'rejected'
      );
      if (movieRequest) {
        await deleteRequest(movieRequest.id);
      }
    } catch (error) {
      console.error('Failed to cancel request:', error);
    }
  }, [deleteRequest, requests]);

  const handlePlayClick = useCallback((tvShow: TVShow) => {
    if (tvShow.plexRatingKey) {
      setPlayerTVShow(tvShow);
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerTVShow(null);
  }, []);


  return (
    <div ref={sectionRef} className="space-y-6">
      {/* Section Header */}
      <div className="flex items-center space-x-3 py-4">
        <div className="flex items-center space-x-2">
          <Search className="h-6 w-6 text-plex-orange" />
          <h3 className="text-2xl font-bold text-white">Search Results</h3>
          {hasSearched && (
            <span className="bg-plex-orange/20 text-plex-orange px-2 py-1 rounded text-sm font-medium">
              {(movies.length + tvShows.length + people.length).toLocaleString()} results
            </span>
          )}
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>


      {/* Loading State */}
      {loading && (
        <div className="responsive-media-grid-compact">
          {Array.from({ length: 20 }).map((_, i) => (
            <div key={i} className="animate-pulse">
              <div className="bg-plex-gray rounded-lg aspect-[2/3] mb-3"></div>
              <div className="space-y-2">
                <div className="h-4 bg-plex-gray rounded w-3/4"></div>
                <div className="h-3 bg-plex-gray rounded w-1/2"></div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {error && !loading && (
        <div className="text-center py-12">
          <div className="bg-red-900/50 border border-red-600 rounded-lg p-6">
            <p className="text-red-300 font-medium">Search Error</p>
            <p className="text-red-200 text-sm mt-1">{error}</p>
          </div>
        </div>
      )}

      {/* No Results */}
      {!loading && !error && hasSearched && movies.length === 0 && tvShows.length === 0 && people.length === 0 && (
        <div className="text-center py-12">
          <p className="text-gray-300">No results found</p>
          <p className="text-gray-400 text-sm mt-1">Try a different search term</p>
        </div>
      )}

      {/* Typing but not searched yet */}
      {!loading && !error && !hasSearched && (
        <div className="text-center py-12">
          <p className="text-gray-300">Enter a search term and press Enter</p>
          <p className="text-gray-400 text-sm mt-1">Start typing to search for movies, TV shows, or people</p>
        </div>
      )}

      {/* Movie Results */}
      {!loading && !error && movies.length > 0 && (
        <>
          <div className="responsive-media-grid-compact">
            {movies.map((movie) => (
              <MovieCard
                key={movie.id}
                movie={movie}
                onClick={() => handleCardClick(movie)}
                onRequestMovie={() => handleRequestMovie(movie)}
                onCancelRequest={() => handleCancelRequest(movie)}
                hideRequestButton={true}
              />
            ))}
          </div>

          {/* Loading More indicator */}
          {loadingMore && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-plex-orange" />
              <span className="ml-2 text-gray-300">Loading more movies...</span>
            </div>
          )}
        </>
      )}

      {/* TV Show Results */}
      {!loading && !error && tvShows.length > 0 && (
        <>
          <div className="responsive-media-grid-compact">
            {tvShows.map((tvShow: TVShow) => (
              <TVShowCard
                key={tvShow.id}
                tvShow={tvShow}
                onClick={() => handleTVShowClick(tvShow)}
                showPlayButton={true}
                onPlayClick={handlePlayClick}
              />
            ))}
          </div>

          {/* Loading More indicator */}
          {loadingMore && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-plex-orange" />
              <span className="ml-2 text-gray-300">Loading more TV shows...</span>
            </div>
          )}
        </>
      )}

      {/* Person Results */}
      {!loading && !error && people.length > 0 && (
        <>
          <div className="responsive-media-grid-compact">
            {people.map((person: PersonSearchResult) => (
              <PersonSearchCard
                key={person.id}
                person={person}
                onClick={() => handlePersonClick(person)}
              />
            ))}
          </div>

          {/* Loading More indicator */}
          {loadingMore && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-plex-orange" />
              <span className="ml-2 text-gray-300">Loading more people...</span>
            </div>
          )}
        </>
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

export default SearchResultsRenderer;
