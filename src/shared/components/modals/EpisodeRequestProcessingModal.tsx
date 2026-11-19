import React from 'react';
import { RequestProcessingModal, ProcessingStep, TorrentAvailabilityResult } from './RequestProcessingModal';
import { TVShow } from '../../../shared/types';
import { formatEpisodeLabel } from '../../utils/tvShowTransformers';

interface EpisodeRequestProcessingModalProps {
  isOpen: boolean;
  tvShow: TVShow;
  selectedEpisodes: { seasonNumber: number; episodeNumbers: number[] };
  steps: ProcessingStep[];
  torrentAvailability?: TorrentAvailabilityResult | null;
  isComplete: boolean;
  onClose: () => void;
}

export const EpisodeRequestProcessingModal: React.FC<EpisodeRequestProcessingModalProps> = ({
  isOpen,
  tvShow,
  selectedEpisodes,
  steps,
  torrentAvailability,
  isComplete,
  onClose
}) => {
  // Format the title to include episode information
  const episodeCount = selectedEpisodes.episodeNumbers.length;
  const seasonNum = selectedEpisodes.seasonNumber;
  const title = episodeCount === 1 
    ? `${tvShow.name} - ${formatEpisodeLabel(seasonNum, selectedEpisodes.episodeNumbers[0])}`
    : `${tvShow.name} - Season ${seasonNum} (${episodeCount} episodes)`;

  return (
    <RequestProcessingModal
      isOpen={isOpen}
      movieTitle={title}
      moviePoster={tvShow.poster_path || undefined}
      mediaType="tv"
      steps={steps}
      torrentAvailability={torrentAvailability}
      isComplete={isComplete}
      onClose={onClose}
    />
  );
};