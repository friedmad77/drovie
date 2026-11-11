import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Star } from '../../../shared/components/ui/icons';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Movie } from '../../../shared/types';
import { useMovieCache } from '../../../shared/contexts/MovieCacheContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';

interface RelatedMoviesProps {
  movieId: number;
}

export const RelatedMovies: React.FC<RelatedMoviesProps> = ({ movieId }) => {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerMovie, setPlayerMovie] = useState<Movie | null>(null);
  const { navigateToMovie } = useDetailsNavigation();
  const { getRelatedMovies, getCachedRelatedMovies } = useMovieCache();

  useEffect(() => {
    const fetchRelatedMovies = async () => {
      if (!movieId) return;
      
      // Check cache first and load instantly if available
      const cachedMovies = getCachedRelatedMovies(movieId);
      if (cachedMovies) {
        setMovies(cachedMovies);
        setLoading(false);
        return;
      }
      
      setLoading(true);
      setError(null);
      
      try {
        const movies = await getRelatedMovies(movieId);
        setMovies(movies);
      } catch (err) {
        console.error('Error fetching related movies:', err);
        setError('Failed to load related movies');
      } finally {
        setLoading(false);
      }
    };

    fetchRelatedMovies();
  }, [movieId, getRelatedMovies, getCachedRelatedMovies]);

  const handleMovieClick = (movie: Movie) => {
    navigateToMovie({ movie, context: 'list' });
  };

  const handlePlayClick = useCallback((movie: Movie) => {
    if (movie.plexRatingKey) {
      setPlayerMovie(movie);
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerMovie(null);
  }, []);

  return (
    <>
      <MovieListSection
        title="Related Movies"
        icon={Star}
        movies={movies}
        loading={loading}
        error={error}
        navigationContext="related"
        onMovieClick={handleMovieClick}
        emptyStateMessage={{
          primary: 'No related movies available.',
          secondary: 'Check back later for related content.'
        }}
        showPlayButton={true}
        onPlayClick={handlePlayClick}
      />

      {/* Plex Player Modal */}
      {playerMovie && playerMovie.plexRatingKey && createPortal(
        <PlexPlayerModal
          isOpen={true}
          onClose={handlePlayerClose}
          ratingKey={playerMovie.plexRatingKey}
          title={playerMovie.title}
          year={playerMovie.release_date ? new Date(playerMovie.release_date).getFullYear() : undefined}
        />,
        document.body
      )}
    </>
  );
};