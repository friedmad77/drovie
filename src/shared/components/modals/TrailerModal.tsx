import React, { useState, useEffect, useCallback } from 'react';
import { X, Loader, ChevronDown, ChevronUp } from '../ui/icons';
import { Button } from '../ui/Button';
import { useAsyncOperation } from '../../../shared/hooks/useAsyncOperation';

export interface TrailerVideo {
  id: string;
  key: string;
  name: string;
  site: string;
  type: string;
  size: number;
  iso_639_1: string;
  iso_3166_1: string;
  published_at: string;
}

interface TrailerModalProps {
  isOpen: boolean;
  onClose: () => void;
  contentId: string;
  contentTitle: string;
  contentType?: 'movie' | 'tv';
  clearLogo?: string | null;
  initialVideo?: TrailerVideo;  // Pre-selected video from ExtrasSection
}

export const TrailerModal: React.FC<TrailerModalProps> = ({
  isOpen,
  onClose,
  contentId,
  contentTitle,
  contentType = 'movie',
  clearLogo,
  initialVideo
}) => {
  const [trailers, setTrailers] = useState<TrailerVideo[]>([]);
  const [selectedTrailer, setSelectedTrailer] = useState<TrailerVideo | null>(null);
  const [showVideoList, setShowVideoList] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const { loading, error, execute } = useAsyncOperation();

  const fetchTrailers = useCallback(async () => {
    await execute(async () => {
      const endpoint = contentType === 'tv'
        ? `/api/tv/${contentId}/videos`
        : `/api/movies/${contentId}/videos`;

      const response = await fetch(endpoint);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        // Constant format string: contentId comes from the URL, and a `%` in it
        // would otherwise be read as a console format specifier.
        console.error('Failed to fetch trailers for %s %s:', contentType, contentId, {
          status: response.status,
          statusText: response.statusText,
          error: errorData
        });
        throw new Error(errorData.error || 'Failed to fetch trailers');
      }

      const data = await response.json();
      setTrailers(data.results || []);
    });
  }, [contentId, contentType, execute]);

  // Fetch trailers when modal opens (skip if initialVideo is provided)
  useEffect(() => {
    if (isOpen && contentId && !initialVideo) {
      fetchTrailers();
    }
  }, [isOpen, contentId, initialVideo, fetchTrailers]);

  // Handle initialVideo: use it directly when modal opens
  useEffect(() => {
    if (isOpen && initialVideo) {
      setSelectedTrailer(initialVideo);
      setTrailers([initialVideo]);
    }
  }, [isOpen, initialVideo]);

  // Auto-select first trailer when trailers load (only if no initialVideo)
  useEffect(() => {
    if (trailers.length > 0 && !selectedTrailer && !initialVideo) {
      setSelectedTrailer(trailers[0]);
    }
  }, [trailers, selectedTrailer, initialVideo]);

  // Trigger fade-in when modal opens
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        setIsVisible(true);
      });
      // Prevent body scroll
      document.body.style.overflow = 'hidden';
    } else {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const handleClose = useCallback(() => {
    setIsClosing(true);
    setIsVisible(false);

    // Wait for fade-out animation
    setTimeout(() => {
      setSelectedTrailer(null);
      setTrailers([]);
      setShowVideoList(false);
      onClose();
    }, 300);
  }, [onClose]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        handleClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  const getYouTubeEmbedUrl = (key: string): string => {
    return `https://www.youtube.com/embed/${key}?autoplay=1&rel=0&modestbranding=1&fs=1`;
  };

  const handleSelectVideo = (trailer: TrailerVideo) => {
    setSelectedTrailer(trailer);
    setShowVideoList(false);
  };

  if (!isOpen && !isClosing) return null;

  return (
    <div
      className={`fixed inset-0 z-[500] bg-black transition-opacity duration-300 ease-in-out flex flex-col ${
        isVisible ? 'opacity-100' : 'opacity-0'
      }`}
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      {/* Fixed Top Header */}
      <div className="flex-shrink-0 py-3 px-4 bg-black/90 border-b border-white/10">
        <div className="flex items-center justify-between gap-4">
          {/* Clear logo or title fallback */}
          <div className="flex-1 min-w-0 flex flex-col justify-center h-12">
            {clearLogo && !logoError ? (
              <img
                src={clearLogo}
                alt={contentTitle}
                className="h-full max-w-[250px] object-contain object-left"
                onError={() => setLogoError(true)}
              />
            ) : (
              <>
                <h2 className="text-white text-lg font-semibold truncate">{contentTitle}</h2>
                {selectedTrailer && (
                  <p className="text-white/60 text-sm truncate">{selectedTrailer.name}</p>
                )}
              </>
            )}
          </div>

          {/* Video selector (if multiple) */}
          {trailers.length > 1 && selectedTrailer && (
            <button
              onClick={() => setShowVideoList(!showVideoList)}
              className="flex items-center gap-2 px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-full transition-colors"
            >
              <span className="text-white text-sm">
                {trailers.findIndex(t => t.id === selectedTrailer.id) + 1} / {trailers.length}
              </span>
              {showVideoList ? (
                <ChevronUp className="w-4 h-4 text-white" />
              ) : (
                <ChevronDown className="w-4 h-4 text-white" />
              )}
            </button>
          )}

          {/* Close button */}
          <button
            onClick={handleClose}
            className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-full transition-colors"
            aria-label="Close"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Video list dropdown (when expanded) */}
        {showVideoList && trailers.length > 1 && (
          <div className="mt-3 max-h-48 overflow-y-auto">
            <div className="space-y-1">
              {trailers.map((trailer) => (
                <button
                  key={trailer.id}
                  onClick={() => handleSelectVideo(trailer)}
                  className={`w-full text-left p-3 rounded-lg transition-colors ${
                    selectedTrailer?.id === trailer.id
                      ? 'bg-plex-orange/20 border border-plex-orange text-white'
                      : 'bg-white/5 border border-transparent text-gray-300 hover:bg-white/10'
                  }`}
                >
                  <div className="font-medium text-sm truncate">{trailer.name}</div>
                  <div className="text-xs opacity-70">
                    {trailer.type} • {trailer.size}p
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Video Content Area */}
      <div className="flex-1 relative flex items-center justify-center bg-black">
        {/* Loading state */}
        {loading && (
          <div className="flex flex-col items-center space-y-4">
            <Loader className="w-12 h-12 animate-spin text-plex-orange" />
            <p className="text-white text-sm">Loading videos...</p>
          </div>
        )}

        {/* Error state */}
        {error && (
          <div className="text-center p-8">
            <p className="text-red-400 text-lg mb-4">{error}</p>
            <div className="flex gap-4 justify-center">
              <Button
                onClick={fetchTrailers}
                className="bg-plex-orange hover:bg-plex-orange/90 text-white"
              >
                Try Again
              </Button>
              <Button
                onClick={handleClose}
                variant="secondary"
                className="border-white/30 text-white hover:bg-white/10"
              >
                Close
              </Button>
            </div>
          </div>
        )}

        {/* No trailers state */}
        {!loading && !error && trailers.length === 0 && (
          <div className="text-center p-8">
            <p className="text-gray-400 text-lg mb-4">
              No trailers available for this {contentType === 'tv' ? 'TV show' : 'movie'}
            </p>
            <Button
              onClick={handleClose}
              variant="secondary"
              className="border-white/30 text-white hover:bg-white/10"
            >
              Close
            </Button>
          </div>
        )}

        {/* YouTube iframe - constrained to viewport with 16:9 aspect ratio */}
        {!loading && !error && selectedTrailer && (
          <div className="w-full h-full flex items-center justify-center">
            <div className="w-full max-h-full" style={{ aspectRatio: '16/9' }}>
              <iframe
                src={getYouTubeEmbedUrl(selectedTrailer.key)}
                title={selectedTrailer.name}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
