import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { PlayCircle } from '../../../shared/components/ui/icons';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Movie } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useMovieCache } from '../../../shared/contexts/MovieCacheContext';
import { usePlexCacheInvalidation } from '../../../shared/hooks/usePlexCacheInvalidation';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { apiClient } from '../../../shared/utils/apiClient';

interface Props {
  title?: string;
}

export interface RecentlyAddedMoviesRef {
  refresh: () => Promise<void>;
}

export const RecentlyAddedMovies = forwardRef<RecentlyAddedMoviesRef, Props>(({ title = "Recently Added to Plex" }, ref) => {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerMovie, setPlayerMovie] = useState<Movie | null>(null);
  const [playerClearLogo, setPlayerClearLogo] = useState<string | undefined>();
  const { sectionRef } = useSectionDetection('recently-added-movies');
  const { getRecentlyAddedPlexMovies, getCachedRecentlyAddedPlexMovies, bustRecentlyAddedPlexCache } = useMovieCache();

  // Enable periodic cache invalidation checking (every 5 minutes)
  usePlexCacheInvalidation(5);

  const fetchRecentlyAddedMovies = useCallback(async (bypassCache = false) => {
    if (bypassCache) {
      bustRecentlyAddedPlexCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedMovies = getCachedRecentlyAddedPlexMovies();
      if (cachedMovies) {
        setMovies(cachedMovies);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const movies = await getRecentlyAddedPlexMovies();
      setMovies(movies);
    } catch (err) {
      console.error('Error fetching recently added movies:', err);
      setError(err instanceof Error ? err.message : 'Failed to load recently added movies');
    } finally {
      setLoading(false);
    }
  }, [getRecentlyAddedPlexMovies, getCachedRecentlyAddedPlexMovies, bustRecentlyAddedPlexCache]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchRecentlyAddedMovies(true)
  }));

  useEffect(() => {
    fetchRecentlyAddedMovies();
  }, [fetchRecentlyAddedMovies]);

  // Listen for Plex availability changes and refresh when new content becomes available
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[RecentlyAddedMovies] ${detail.transitionedToAvailable} movies became available, busting cache and refreshing...`);
      bustRecentlyAddedPlexCache();
      fetchRecentlyAddedMovies();
    }
  });


  const handleRefresh = useCallback(() => {
    fetchRecentlyAddedMovies(true);
  }, [fetchRecentlyAddedMovies]);

  const handlePlayClick = useCallback((movie: Movie) => {
    if (movie.plexRatingKey) {
      setPlayerMovie(movie);
      setPlayerClearLogo(undefined);
      // Fetch clearLogo asynchronously - player opens immediately, logo appears when loaded
      apiClient.enrichMovie(movie.id)
        .then(data => { if (data?.clearLogo) setPlayerClearLogo(data.clearLogo); })
        .catch(() => {});
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerMovie(null);
    setPlayerClearLogo(undefined);
  }, []);

  return (
    <>
      <MovieListSection
        sectionId="recently-added-movies"
        title={title}
        icon={PlayCircle}
        movies={movies}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        navigationContext="recent"
        emptyStateMessage={{
          primary: 'No recently added movies found.',
          secondary: 'Check your Plex server configuration.'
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
          clearLogo={playerClearLogo}
        />,
        document.body
      )}
    </>
  );
});