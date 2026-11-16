import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Film } from '../ui/icons';
import { ExtraCard } from '../ui/ExtraCard';
import { TrailerModal, TrailerVideo } from '../modals/TrailerModal';
import { Video } from '../../types';

interface ExtrasSectionProps {
  contentId: string;
  contentTitle: string;
  contentType: 'movie' | 'tv';
  clearLogo?: string | null;
  /** Rendered under the shelf, e.g. external links and networks. Keeps the section visible with no videos. */
  footer?: React.ReactNode;
}

export const ExtrasSection: React.FC<ExtrasSectionProps> = ({
  contentId,
  contentTitle,
  contentType,
  clearLogo,
  footer
}) => {
  const [extras, setExtras] = useState<Video[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<TrailerVideo | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const fetchExtras = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const endpoint = contentType === 'tv'
        ? `/api/tv/${contentId}/extras`
        : `/api/movies/${contentId}/extras`;

      const response = await fetch(endpoint);

      if (!response.ok) {
        throw new Error('Failed to fetch extras');
      }

      const data = await response.json();
      setExtras(data.results || []);
    } catch (err) {
      console.error('Error fetching extras:', err);
      setError('Failed to load extras');
    } finally {
      setLoading(false);
    }
  }, [contentId, contentType]);

  useEffect(() => {
    if (contentId) {
      fetchExtras();
    }
  }, [contentId, fetchExtras]);

  const handleCardClick = (video: Video) => {
    // Convert Video to TrailerVideo format (they're compatible)
    setSelectedVideo(video as TrailerVideo);
    setIsModalOpen(true);
  };

  const handleModalClose = () => {
    setIsModalOpen(false);
    setSelectedVideo(null);
  };

  // Don't render anything while loading or if no extras
  if (loading) {
    return (
      <div className="w-full">
        <div className="flex items-center space-x-3 mb-4">
          <div className="flex items-center space-x-2">
            <Film className="h-6 w-6 text-plex-orange" />
            <h2 className="text-2xl font-bold text-white">Extras</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>

        {/* Loading skeleton */}
        <div className="flex overflow-x-auto scrollbar-hide space-x-4 pb-0">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex-shrink-0 w-56 sm:w-64">
              <div className="w-full aspect-video rounded-lg bg-white/5 animate-pulse" />
              <div className="mt-2 h-4 bg-white/5 rounded animate-pulse w-3/4" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Hide section if no extras or error (unless there's a footer to show)
  if (error || extras.length === 0) {
    if (!footer) return null;
    return (
      <div className="w-full">
        <div className="flex items-center space-x-3 mb-4">
          <div className="flex items-center space-x-2">
            <Film className="h-6 w-6 text-plex-orange" />
            <h2 className="text-2xl font-bold text-white">Extras</h2>
          </div>
          <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
        </div>
        <div data-testid="extras-footer">{footer}</div>
      </div>
    );
  }

  return (
    <div className="w-full">
      {/* Section Header - matches CastSection style */}
      <div className="flex items-center space-x-3 mb-4">
        <div className="flex items-center space-x-2">
          <Film className="h-6 w-6 text-plex-orange" />
          <h2 className="text-2xl font-bold text-white">Extras</h2>
          <span className="text-gray-400 text-sm">({extras.length})</span>
        </div>
        <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/50 to-transparent"></div>
      </div>

      {/* Horizontal scroll container */}
      <div className="flex overflow-x-auto scrollbar-hide space-x-4 pb-0">
        {extras.map((video) => (
          <ExtraCard
            key={video.id}
            video={video}
            onClick={handleCardClick}
          />
        ))}
      </div>

      {footer && <div data-testid="extras-footer" className="mt-6 pr-4">{footer}</div>}

      {/* Trailer Modal - rendered via portal to escape stacking context */}
      {createPortal(
        <TrailerModal
          isOpen={isModalOpen}
          onClose={handleModalClose}
          contentId={contentId}
          contentTitle={contentTitle}
          contentType={contentType}
          clearLogo={clearLogo}
          initialVideo={selectedVideo || undefined}
        />,
        document.body
      )}
    </div>
  );
};

ExtrasSection.displayName = 'ExtrasSection';
