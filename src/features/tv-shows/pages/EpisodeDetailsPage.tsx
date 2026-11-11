import React from 'react';
import { useParams } from 'react-router-dom';
import { EpisodeDetailsContent } from '../components/EpisodeDetailsContent';

export const EpisodeDetailsPage: React.FC = () => {
  const { tvShowId, seasonNumber, episodeNumber } = useParams<{
    tvShowId: string;
    seasonNumber: string;
    episodeNumber: string;
  }>();

  if (!tvShowId || !seasonNumber || !episodeNumber) {
    return (
      <div className="min-h-screen bg-plex-black text-white flex items-center justify-center">
        <p className="text-gray-400">Invalid episode URL</p>
      </div>
    );
  }

  return (
    <EpisodeDetailsContent
      tvShowId={parseInt(tvShowId)}
      seasonNumber={parseInt(seasonNumber)}
      episodeNumber={parseInt(episodeNumber)}
      isInDrawer={false}
    />
  );
};

EpisodeDetailsPage.displayName = 'EpisodeDetailsPage';
