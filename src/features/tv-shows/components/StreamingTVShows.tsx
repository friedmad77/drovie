import { useState, useEffect, useCallback, useImperativeHandle, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { Whatshot } from '../../../shared/components/ui/icons';
import { RichTVShowListSection } from './RichTVShowListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { TVShow } from '../../../shared/types';
import { useSectionDetection } from '../../../shared/hooks/useSectionDetection';
import { useTVShowCache } from '../../../shared/contexts/TVShowCacheContext';
import { usePlexAvailabilityEvents } from '../../../shared/hooks/usePlexAvailabilityEvents';
import { useServerEvents } from '../../../shared/contexts/ServerEventsContext';

interface Props {
  title?: string;
}

export interface StreamingTVShowsRef {
  refresh: () => Promise<void>;
}

export const StreamingTVShows = forwardRef<StreamingTVShowsRef, Props>(({ title = "Popular Streaming TV Shows" }, ref) => {
  const [tvShows, setTVShows] = useState<TVShow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerTVShow, setPlayerTVShow] = useState<TVShow | null>(null);
  const { sectionRef } = useSectionDetection('streaming-tv');
  const { getStreamingTVShows, getCachedStreamingTVShows, bustStreamingTVShowsCache } = useTVShowCache();
  const { subscribe } = useServerEvents();

  const fetchStreamingTVShows = useCallback(async (bypassCache = false) => {
    if (bypassCache) {
      bustStreamingTVShowsCache();
    }

    // Check cache first and load instantly if available (unless bypassing)
    if (!bypassCache) {
      const cachedTVShows = getCachedStreamingTVShows();
      if (cachedTVShows) {
        setTVShows(cachedTVShows);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      const tvShows = await getStreamingTVShows();
      setTVShows(tvShows);
      setError(null);
    } catch (err) {
      console.error('Error fetching streaming TV shows:', err);
      setError(err instanceof Error ? err.message : 'Failed to load streaming TV shows');
    } finally {
      setLoading(false);
    }
  }, [getStreamingTVShows, getCachedStreamingTVShows, bustStreamingTVShowsCache]);

  useImperativeHandle(ref, () => ({
    refresh: () => fetchStreamingTVShows(true)
  }));

  useEffect(() => {
    fetchStreamingTVShows();
  }, [fetchStreamingTVShows]);

  // Listen for Plex availability changes and refresh
  usePlexAvailabilityEvents((detail) => {
    if (detail.transitionedToAvailable > 0) {
      console.log(`[StreamingTVShows] ${detail.transitionedToAvailable} items became available, refreshing...`);
      fetchStreamingTVShows(true);
    }
  });

  // Listen for SSE request changes and refresh
  useEffect(() => {
    const unsubscribe = subscribe('request:changed', () => {
      console.log('[StreamingTVShows] Server event received, refreshing TV shows...');
      fetchStreamingTVShows(true);
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe]); // fetchStreamingTVShows intentionally omitted to prevent re-subscriptions

  const handleRefresh = useCallback(() => {
    fetchStreamingTVShows(true);
  }, [fetchStreamingTVShows]);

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
        icon={Whatshot}
        tvShows={tvShows}
        loading={loading}
        error={error}
        sectionRef={sectionRef}
        sectionId="streaming-tv"
        navigationContext="streaming-tv"
        showRank={true}
        emptyStateMessage={{
          primary: 'No streaming TV shows available.',
          secondary: 'Check your configuration.'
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

export default StreamingTVShows;