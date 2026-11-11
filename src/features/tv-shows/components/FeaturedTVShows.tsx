import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { TvGen } from '../../../shared/components/ui/icons';
import { TVShow } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { RichTVShowListSection } from './RichTVShowListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';
import { useTVShowCache } from '../contexts/UnifiedTVShowContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';

interface FeaturedTVShowsProps {
  title?: string;
}

export interface FeaturedTVShowsRef {
  refresh: () => Promise<void>;
}

export const FeaturedTVShows = forwardRef<FeaturedTVShowsRef, FeaturedTVShowsProps>(({ title = 'Trending TV Shows This Week' }, ref) => {
  const [tvShows, setTVShows] = useState<TVShow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerTVShow, setPlayerTVShow] = useState<TVShow | null>(null);
  const { sectionRef } = useSectionDetection('featured-tv');
  const { getTrendingTVShows, getCachedTrendingTVShows, bustTrendingTVShowsCache } = useTVShowCache();
  const { navigateToTVShow } = useDetailsNavigation();
  const { subscribe } = useServerEvents();

  const fetchTrendingTVShows = useCallback(async (bypassCache = false) => {
    if (bypassCache) {
      bustTrendingTVShowsCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedTVShows = getCachedTrendingTVShows();
      if (cachedTVShows) {
        setTVShows(cachedTVShows);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const tvShows = await getTrendingTVShows();
      setTVShows(Array.isArray(tvShows) ? tvShows : []);
    } catch (err) {
      console.error('Error fetching trending TV shows:', err);
      setError(err instanceof Error ? err.message : 'Failed to load trending TV shows');
      setTVShows([]); // Ensure tvShows is always an array even on error
    } finally {
      setLoading(false);
    }
  }, [getTrendingTVShows, getCachedTrendingTVShows, bustTrendingTVShowsCache]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchTrendingTVShows(true)
  }));

  useEffect(() => {
    fetchTrendingTVShows();
  }, [fetchTrendingTVShows]);

  // Listen for Plex availability changes and refresh
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[FeaturedTVShows] ${detail.transitionedToAvailable} items became available, refreshing...`);
      fetchTrendingTVShows(true);
    }
  });

  // Listen for SSE request changes and refresh
  useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      console.log('[FeaturedTVShows] Server event received, refreshing TV shows...');
      fetchTrendingTVShows(true);
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // fetchTrendingTVShows intentionally omitted to prevent re-subscriptions

  // Custom click handler for TV shows
  const handleTVShowClick = (tvShow: TVShow) => {
    navigateToTVShow({ tvShow, context: 'featured' });
  };

  const handleRefresh = useCallback(() => {
    fetchTrendingTVShows(true);
  }, [fetchTrendingTVShows]);

  const handlePlayClick = useCallback((tvShow: TVShow) => {
    if (tvShow.plexRatingKey) {
      setPlayerTVShow(tvShow);
    }
  }, []);

  const handlePlayerClose = useCallback(() => {
    setPlayerTVShow(null);
  }, []);

  return (
    <>
      <RichTVShowListSection
        title={title}
        icon={TvGen}
        tvShows={tvShows || []}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        sectionId="featured-tv"
        navigationContext="featured"
        onTVShowClick={handleTVShowClick}
        showRank={true}
        emptyStateMessage={{
          primary: 'No trending TV shows available.',
          secondary: 'Check back later for trending content.'
        }}
        onRefresh={handleRefresh}
        isRefreshing={loading}
        hideSeasonEpisodeCount={true}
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
        />,
        document.body
      )}
    </>
  );
});