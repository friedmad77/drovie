import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { Theaters } from '../../../shared/components/ui/icons';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Movie } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useMovieCache } from '../../../shared/contexts/MovieCacheContext';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';


interface Props {
  title?: string;
}

export interface InTheatersMoviesRef {
  refresh: () => Promise<void>;
}

export const InTheatersMovies = forwardRef<InTheatersMoviesRef, Props>(({ title = "In Theaters Now" }, ref) => {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerMovie, setPlayerMovie] = useState<Movie | null>(null);
  const { sectionRef } = useSectionDetection('in-theaters');
  const { getInTheatersMovies, getCachedInTheatersMovies, bustInTheatersMoviesCache} = useMovieCache();
  const { subscribe } = useServerEvents();

  const fetchInTheatersMovies = useCallback(async (bypassCache = false) => {
    if (bypassCache) {
      bustInTheatersMoviesCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedMovies = getCachedInTheatersMovies();
      if (cachedMovies) {
        setMovies(cachedMovies);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const movies = await getInTheatersMovies();
      setMovies(movies);
    } catch (err) {
      console.error('Error fetching in theaters movies:', err);
      setError(err instanceof Error ? err.message : 'Failed to load now playing movies');
    } finally {
      setLoading(false);
    }
  }, [getInTheatersMovies, getCachedInTheatersMovies, bustInTheatersMoviesCache]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchInTheatersMovies(true)
  }));

  useEffect(() => {
    fetchInTheatersMovies();
  }, [fetchInTheatersMovies]);

  // Listen for Plex availability changes and refresh
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[InTheatersMovies] ${detail.transitionedToAvailable} items became available, refreshing...`);
      fetchInTheatersMovies(true);
    }
  });

  // Listen for SSE request changes and refresh
  useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      console.log('[InTheatersMovies] Server event received, refreshing movies...');
      fetchInTheatersMovies(true);
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // fetchInTheatersMovies intentionally omitted to prevent re-subscriptions


  const handleRefresh = useCallback(() => {
    fetchInTheatersMovies(true);
  }, [fetchInTheatersMovies]);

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
        sectionId="in-theaters"
        title={title}
        icon={Theaters}
        movies={movies}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        navigationContext="intheaters"
        emptyStateMessage={{
          primary: 'No movies currently in theaters.',
          secondary: 'Check back later for new releases.'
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