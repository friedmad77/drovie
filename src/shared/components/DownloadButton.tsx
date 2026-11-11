import React, { useState } from 'react';
import { FindReplace } from './ui/icons';
import { Tooltip } from './ui/Tooltip';
import { TorrentSearchModal } from './modals/TorrentSearchModal';

interface DownloadButtonProps {
  requestId: string;
  movieTitle: string;
  movieYear?: string;
  imdbId?: string;
  onDownloadStart: (transferData: { id: number; status: string; progress: number }) => void;
  torrentAvailability?: {
    count: number;
    bestQuality: string | null;
    bestSeeders: number;
    healthScore: number;
    lastChecked: Date;
  };
}

export const DownloadButton: React.FC<DownloadButtonProps> = ({
  requestId,
  movieTitle,
  movieYear,
  imdbId,
  onDownloadStart,
  torrentAvailability
}) => {
  const [showModal, setShowModal] = useState(false);

  return (
    <>
      <Tooltip content="Search Torrents" position="top">
        <button
          onClick={() => setShowModal(true)}
          className="p-1.5 text-blue-400 hover:text-blue-300 hover:bg-blue-900/30 rounded-md transition-colors"
        >
          <FindReplace className="h-4 w-4" />
        </button>
      </Tooltip>

      <TorrentSearchModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        requestId={requestId}
        movieTitle={movieTitle}
        movieYear={movieYear}
        imdbId={imdbId}
        onDownloadStart={onDownloadStart}
        torrentAvailability={torrentAvailability}
      />
    </>
  );
};

