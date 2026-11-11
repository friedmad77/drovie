/**
 * NextEpisodeModal component
 * Post-playback modal prompting user to play the next episode
 */

import React from 'react';
import { createPortal } from 'react-dom';
import { NextEpisodeResult } from '../../../shared/utils/seasonUtils';
import { Play } from '../../../shared/components/ui/icons';
import { formatEpisodeLabel } from '../../../shared/utils/tvShowTransformers';

interface NextEpisodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPlayNext: () => void;
  nextEpisode: NextEpisodeResult | null;
  showTitle: string;
}

export const NextEpisodeModal: React.FC<NextEpisodeModalProps> = ({
  isOpen,
  onClose,
  onPlayNext,
  nextEpisode,
  showTitle
}) => {
  if (!isOpen || !nextEpisode) return null;

  const episodeString = formatEpisodeLabel(nextEpisode.seasonNumber, nextEpisode.episodeNumber);

  return createPortal(
    <div className="fixed inset-0 z-[600] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-plex-card border border-white/20 rounded-lg p-6 max-w-md w-full shadow-2xl">
        <h2 className="text-xl font-bold text-white mb-4">
          {nextEpisode.isRewatch ? 'Watch Again?' : 'Up Next'}
        </h2>

        <div className="space-y-2 mb-6">
          <p className="text-gray-300">
            {showTitle}
          </p>
          <p className="text-lg text-white font-semibold">
            {episodeString}: {nextEpisode.episode.name}
          </p>
          {nextEpisode.remainingTime && (
            <p className="text-sm text-gray-400">
              Resume where you left off
            </p>
          )}
        </div>

        <div className="flex gap-3">
          <button
            onClick={onPlayNext}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-yellow-500 hover:bg-yellow-600 text-black font-semibold rounded-lg transition-colors"
          >
            <Play className="w-4 h-4" />
            <span>{nextEpisode.remainingTime ? 'Resume' : 'Play'}</span>
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

NextEpisodeModal.displayName = 'NextEpisodeModal';
