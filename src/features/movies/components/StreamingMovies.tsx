import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { Whatshot } from '../../../shared/components/ui/icons';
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

export interface StreamingMoviesRef {
  refresh: () => Promise<void>;
}

export const StreamingMovies = forwardRef<StreamingMoviesRef, Props>(({ title = "Streaming Movie Charts" }, ref) => {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerMovie, setPlayerMovie] = useState<Movie | null>(null);
  const { sectionRef } = useSectionDetection('streaming-movies');
  const { getStreamingMovies, getCachedStreamingMovies, bustStreamingMoviesCache } = useMovieCache();
  const { subscribe } = useServerEvents();

  const fetchStreamingMovies = useCallback(async (bypassCache = false) => {
    if (bypassCache) {
      bustStreamingMoviesCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedMovies = getCachedStreamingMovies();
      if (cachedMovies) {
        setMovies(cachedMovies);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const movies = await getStreamingMovies();
      setMovies(movies);
      setError(null);
    } catch (err) {
      console.error('Error fetching streaming movies:', err);
      setError(err instanceof Error ? err.message : 'Failed to load streaming movies');
    } finally {
      setLoading(false);
    }
  }, [getStreamingMovies, getCachedStreamingMovies, bustStreamingMoviesCache]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchStreamingMovies(true)
  }));

  useEffect(() => {
    fetchStreamingMovies();
  }, [fetchStreamingMovies]);

  // Listen for Plex availability changes and refresh
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[StreamingMovies] ${detail.transitionedToAvailable} items became available, refreshing...`);
      fetchStreamingMovies(true);
    }
  });

  // Listen for SSE request changes and refresh
  useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      console.log('[StreamingMovies] Server event received, refreshing movies...');
      fetchStreamingMovies(true);
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // fetchStreamingMovies intentionally omitted to prevent re-subscriptions


  const handleRefresh = useCallback(() => {
    fetchStreamingMovies(true);
  }, [fetchStreamingMovies]);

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
        title={title}
        icon={Whatshot}
        movies={movies}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        navigationContext="streaming"
        showRank={true}
        emptyStateMessage={{
          primary: 'No streaming movies available.',
          secondary: 'Check your configuration.'
        }}
        sectionId="streaming-movies"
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

export default StreamingMovies;