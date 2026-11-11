import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { PlayCircle } from '../../../shared/components/ui/icons';
import { TVShowListSection } from '../../../shared/components/ui/TVShowListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { TVShow } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useTVShowCache } from '../../../shared/contexts/TVShowCacheContext';
import { usePlexCacheInvalidation } from '../../../shared/hooks/usePlexCacheInvalidation';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';
import { apiClient } from '../../../shared/utils/apiClient';

interface Props {
  title?: string;
}

export interface RecentlyAddedTVShowsRef {
  refresh: () => Promise<void>;
}

export const RecentlyAddedTVShows = forwardRef<RecentlyAddedTVShowsRef, Props>(({ title = "TV Shows Recently Added to Plex" }, ref) => {
  const [tvShows, setTVShows] = useState<TVShow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerTVShow, setPlayerTVShow] = useState<TVShow | null>(null);
  const [playerClearLogo, setPlayerClearLogo] = useState<string | undefined>();
  const { sectionRef } = useSectionDetection('recently-added-tv');
  const { getRecentlyAddedPlexTVShows, getCachedRecentlyAddedPlexTVShows, bustRecentlyAddedPlexTVCache } = useTVShowCache();
  const { navigateToTVShow, navigateToSeason } = useDetailsNavigation();

  // Enable periodic cache invalidation checking (every 5 minutes)
  usePlexCacheInvalidation(5);

  const fetchRecentlyAddedTVShows = useCallback(async (bypassCache = false) => {
    if (bypassCache) {
      bustRecentlyAddedPlexTVCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedTVShows = getCachedRecentlyAddedPlexTVShows();
      if (cachedTVShows) {
        setTVShows(cachedTVShows);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const tvShows = await getRecentlyAddedPlexTVShows();
      setTVShows(tvShows);
    } catch (err) {
      console.error('Error fetching recently added TV shows:', err);
      setError(err instanceof Error ? err.message : 'Failed to load recently added TV shows');
    } finally {
      setLoading(false);
    }
  }, [getRecentlyAddedPlexTVShows, getCachedRecentlyAddedPlexTVShows, bustRecentlyAddedPlexTVCache]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchRecentlyAddedTVShows(true)
  }));

  useEffect(() => {
    fetchRecentlyAddedTVShows();
  }, [fetchRecentlyAddedTVShows]);

  // Listen for Plex availability changes and refresh when new content becomes available
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[RecentlyAddedTVShows] ${detail.transitionedToAvailable} items became available, busting cache and refreshing...`);
      bustRecentlyAddedPlexTVCache();
      fetchRecentlyAddedTVShows();
    }
  });

  const handleTVShowClick = (tvShow: TVShow) => {
    // Check if this is episode data (has episode-specific metadata)
    const episodeData = tvShow as unknown as { show_name?: string; episode_index?: number; season_index?: number };
    const hasEpisodeData = Boolean(episodeData.show_name && episodeData.episode_index);

    if (hasEpisodeData && episodeData.season_index) {
      // Navigate to season details page for episodes
      navigateToSeason({
        tvShowId: tvShow.id,
        seasonNumber: episodeData.season_index,
        tvShow
      });
    } else {
      // Navigate to TV show details page for non-episode items
      navigateToTVShow({ tvShow, context: 'recent' });
    }
  };

  const handleRefresh = useCallback(() => {
    fetchRecentlyAddedTVShows(true);
  }, [fetchRecentlyAddedTVShows]);

  const handlePlayClick = useCallback((tvShow: TVShow) => {
    if (tvShow.plexRatingKey) {
      setPlayerTVShow(tvShow);
      setPlayerClearLogo(undefined);
      // Fetch clearLogo asynchronously - player opens immediately, logo appears when loaded
      apiClient.enrichTVShow(tvShow.id)
        .then(data => { if (data?.clearLogo) setPlayerClearLogo(data.clearLogo); })
        .catch(() => {});
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerTVShow(null);
    setPlayerClearLogo(undefined);
  }, []);

  return (
    <>
      <TVShowListSection
        title={title}
        icon={PlayCircle}
        tvShows={tvShows}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        sectionId="recently-added-tv"
        navigationContext="recent-tv"
        onTVShowClick={handleTVShowClick}
        emptyStateMessage={{
          primary: 'No recently added TV shows found.',
          secondary: 'Check your Plex server configuration.'
        }}
        onRefresh={handleRefresh}
        isRefreshing={loading}
        showPlayButton={true}
        onPlayClick={handlePlayClick}
      />

      {/* Plex Player Modal */}
      {playerTVShow && playerTVShow.plexRatingKey && createPortal(
        <PlexPlayerModal
          isOpen={true}
          onClose={handlePlayerClose}
          ratingKey={playerTVShow.plexRatingKey}
          title={playerTVShow.name}
          year={playerTVShow.first_air_date ? new Date(playerTVShow.first_air_date).getFullYear() : undefined}
          clearLogo={playerClearLogo}
        />,
        document.body
      )}
    </>
  );
});

export default RecentlyAddedTVShows;