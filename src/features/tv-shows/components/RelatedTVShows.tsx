import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Star } from '../../../shared/components/ui/icons';
import { TVShowListSection } from '../../../shared/components/ui/TVShowListSection';
import { PlexPlayerModal } from '../../streaming/components/PlexPlayerModal';
import { TVShow } from '../../../shared/types';
import { useUnifiedTVShows } from '../contexts/UnifiedTVShowContext';
import { useDetailsNavigation } from '../../../shared/hooks/useDetailsNavigation';

interface RelatedTVShowsProps {
  tvShowId: number;
}

export const RelatedTVShows: React.FC<RelatedTVShowsProps> = ({ tvShowId }) => {
  const [tvShows, setTVShows] = useState<TVShow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playerTVShow, setPlayerTVShow] = useState<TVShow | null>(null);
  const { navigateToTVShow } = useDetailsNavigation();
  const { getRelatedTVShows, getCachedRelatedTVShows } = useUnifiedTVShows();

  useEffect(() => {
    const fetchRelatedTVShows = async () => {
      if (!tvShowId) return;
      
      // Check cache first and load instantly if available
      const cachedTVShows = getCachedRelatedTVShows(tvShowId);
      if (cachedTVShows) {
        setTVShows(cachedTVShows);
        setLoading(false);
        return;
      }
      
      setLoading(true);
      setError(null);
      
      try {
        const shows = await getRelatedTVShows(tvShowId);
        setTVShows(shows);
      } catch (err) {
        console.error('Error fetching related TV shows:', err);
        setError('Failed to load related TV shows');
      } finally {
        setLoading(false);
      }
    };

    fetchRelatedTVShows();
  }, [tvShowId, getRelatedTVShows, getCachedRelatedTVShows]);

  const handleTVShowClick = (tvShow: TVShow) => {
    navigateToTVShow({ tvShow, context: 'list' });
  };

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
      <TVShowListSection
        title="Related TV Shows"
        icon={Star}
        tvShows={tvShows}
        loading={loading}
        error={error}
        navigationContext="related"
        onTVShowClick={handleTVShowClick}
        emptyStateMessage={{
          primary: 'No related TV shows available.',
          secondary: 'Check back later for related content.'
        }}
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
};
