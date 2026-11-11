import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { LocalActivity } from '../../../shared/components/ui/icons';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Movie } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useMovieCache } from '../../../shared/contexts/MovieCacheContext';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';


interface FeaturedMoviesProps {
  title?: string;
}

export interface FeaturedMoviesRef {
  refresh: () => Promise<void>;
}

export const FeaturedMovies = forwardRef<FeaturedMoviesRef, FeaturedMoviesProps>(({ title = 'Trending This Week' }, ref) => {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerMovie, setPlayerMovie] = useState<Movie | null>(null);
  const { sectionRef } = useSectionDetection('featured-movies');
  const { getTrendingMovies, getCachedTrendingMovies, bustTrendingMoviesCache } = useMovieCache();
  const { subscribe } = useServerEvents();

  const fetchTrendingMovies = useCallback(async (bypassCache = false) => {
    if (bypassCache) {
      bustTrendingMoviesCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedMovies = getCachedTrendingMovies();
      if (cachedMovies) {
        setMovies(cachedMovies);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const movies = await getTrendingMovies();
      setMovies(movies);
    } catch (err) {
      console.error('Error fetching trending movies:', err);
      setError(err instanceof Error ? err.message : 'Failed to load trending movies');
    } finally {
      setLoading(false);
    }
  }, [getTrendingMovies, getCachedTrendingMovies, bustTrendingMoviesCache]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchTrendingMovies(true)
  }));

  useEffect(() => {
    fetchTrendingMovies();
  }, [fetchTrendingMovies]);

  // Listen for Plex availability changes and refresh
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[FeaturedMovies] ${detail.transitionedToAvailable} items became available, refreshing...`);
      fetchTrendingMovies(true);
    }
  });

  // Listen for SSE request changes and refresh
  useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      console.log('[FeaturedMovies] Server event received, refreshing movies...');
      fetchTrendingMovies(true);
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // fetchTrendingMovies intentionally omitted to prevent re-subscriptions



  const handleRefresh = useCallback(() => {
    fetchTrendingMovies(true);
  }, [fetchTrendingMovies]);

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
        sectionId="featured-movies"
        title={title}
        icon={LocalActivity}
        movies={movies}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        navigationContext="featured"
        showRank={true}
        emptyStateMessage={{
          primary: 'No trending movies available.',
          secondary: 'Check back later for trending content.'
        }}
        onRefresh={handleRefresh}
        isRefreshing={loading}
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
});