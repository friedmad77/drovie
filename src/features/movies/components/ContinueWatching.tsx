import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { MotionPlay } from '../../../shared/components/ui/icons';
import { MovieListSection } from '../../../shared/components/ui/MovieListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { Movie } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useMovieCache, ContinueWatchingItem } from '../../../shared/contexts/MovieCacheContext';
import { useAuth } from '../../authentication/AuthContext';
import { apiClient } from '../../../shared/utils/apiClient';

interface Props {
  title?: string;
}

export interface ContinueWatchingRef {
  refresh: () => Promise<void>;
}

// Convert ContinueWatchingItem to Movie format for MovieListSection
const convertToMovie = (item: ContinueWatchingItem): Movie => {
  return {
    id: item.id,
    title: item.title,
    overview: item.overview,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    release_date: item.release_date || item.first_air_date || '',
    vote_average: item.vote_average,
    genre_ids: item.genre_ids,
    runtime: item.runtime,
    imdb_id: item.imdb_id,
    content_rating: item.content_rating,
    popularity: item.popularity,
    isAvailableOnPlex: item.isAvailableOnPlex,
    isManualOverride: item.isManualOverride,
    // Include watch progress data
    viewOffset: item.viewOffset,
    watchDuration: item.watchDuration,
    plexRatingKey: item.plexRatingKey,
    // Include episode info for TV episodes
    contentType: item.contentType,
    episodeInfo: item.episodeInfo
  };
};

export const ContinueWatching = forwardRef<ContinueWatchingRef, Props>(({ title = "Continue Watching" }, ref) => {
  const [items, setItems] = useState<ContinueWatchingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerMovie, setPlayerMovie] = useState<Movie | null>(null);
  const [playerClearLogo, setPlayerClearLogo] = useState<string | undefined>();
  const { sectionRef } = useSectionDetection('continue-watching');
  const { getContinueWatching, getCachedContinueWatching, bustContinueWatchingCache } = useMovieCache();
  const { user, isAuthenticated } = useAuth();

  // Don't fetch if user doesn't have a Plex token
  const hasPlexToken = isAuthenticated && !!user?.hasPlexToken;

  const fetchContinueWatching = useCallback(async (bypassCache = false) => {
    // Don't fetch if no Plex token
    if (!hasPlexToken) {
      setItems([]);
      setLoading(false);
      return;
    }

    if (bypassCache) {
      bustContinueWatchingCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedItems = getCachedContinueWatching();
      if (cachedItems) {
        setItems(cachedItems);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const fetchedItems = await getContinueWatching();
      setItems(fetchedItems);
    } catch (err) {
      console.error('Error fetching continue watching:', err);
      setError(err instanceof Error ? err.message : 'Failed to load continue watching');
    } finally {
      setLoading(false);
    }
  }, [getContinueWatching, getCachedContinueWatching, bustContinueWatchingCache, hasPlexToken]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchContinueWatching(true)
  }));

  useEffect(() => {
    fetchContinueWatching();
  }, [fetchContinueWatching]);

  const handleRefresh = useCallback(() => {
    fetchContinueWatching(true);
  }, [fetchContinueWatching]);

  const handlePlayClick = useCallback((movie: Movie) => {
    if (movie.plexRatingKey) {
      setPlayerMovie(movie);
      setPlayerClearLogo(undefined);
      // Fetch clearLogo asynchronously - player opens immediately, logo appears when loaded
      const fetchPromise = movie.contentType === 'episode'
        ? apiClient.enrichTVShow(movie.episodeInfo?.showId || movie.id)
        : apiClient.enrichMovie(movie.id);
      fetchPromise
        .then(data => { if (data?.clearLogo) setPlayerClearLogo(data.clearLogo); })
        .catch(() => {});
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerMovie(null);
    setPlayerClearLogo(undefined);
    // Refresh the continue watching list after closing the player
    // to update progress
    fetchContinueWatching(true);
  }, [fetchContinueWatching]);

  // Don't render the section if user doesn't have Plex token
  if (!hasPlexToken) {
    return null;
  }

  // Convert items to Movie format for MovieListSection
  const movies: Movie[] = items.map(convertToMovie);

  return (
    <>
      <MovieListSection
        sectionId="continue-watching"
        title={title}
        icon={MotionPlay}
        movies={movies}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        navigationContext="continue-watching"
        emptyStateMessage={{
          primary: 'Nothing in progress.',
          secondary: 'Start watching something on Plex!'
        }}
        onRefresh={handleRefresh}
        isRefreshing={loading}
        showPlayButton={true}
        onPlayClick={handlePlayClick}
        forceHorizontalRow={true}
      />

      {/* Plex Player Modal - rendered via portal to ensure fullscreen works */}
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
