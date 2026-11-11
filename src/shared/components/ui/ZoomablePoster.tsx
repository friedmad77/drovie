import React, { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Film } from './icons';
import { getPosterUrl, handlePosterError } from '../../utils/posterUtils';

interface ZoomablePosterProps {
  posterPath: string | null;
  alt: string;
  className?: string;
  fallbackClassName?: string;
  onError?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
  showFallback?: boolean;
  isFadingOut?: boolean;
  /**
   * When true and `posterPath` is null, show a skeleton placeholder briefly
   * instead of the "No Poster" fallback. This prevents "late skeleton" flashes
   * when poster_path arrives asynchronously via enrichment.
   */
  skeletonWhileMissing?: boolean;
  /**
   * How long to show skeleton while posterPath is missing before falling back.
   * Only used when `skeletonWhileMissing` is true.
   */
  missingPosterFallbackDelayMs?: number;
}

/**
 * Enhanced poster component with zoom functionality
 * Click to enlarge to 75% of screen height with smooth animations
 * Click again or press ESC to return to original size
 */
export const ZoomablePoster: React.FC<ZoomablePosterProps> = ({
  posterPath,
  alt,
  className = "w-full h-full object-contain cursor-pointer",
  fallbackClassName = "w-full h-full bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center",
  onError,
  showFallback = true,
  isFadingOut = false,
  skeletonWhileMissing = false,
  missingPosterFallbackDelayMs = 1200
}) => {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isZoomed, setIsZoomed] = useState(false);
  const [showMissingSkeleton, setShowMissingSkeleton] = useState(false);
  
  const originalRef = useRef<HTMLDivElement>(null);
  const originalImageRef = useRef<HTMLImageElement>(null);
  const zoomedImageRef = useRef<HTMLImageElement>(null);

  // Reset loaded state when poster changes (for navigation between movies)
  // Also check if image is already cached and loaded
  useEffect(() => {
    setIsLoaded(false);
    setHasError(false);
    setIsLoading(true);

    // Check if image is already cached/loaded after a brief delay
    // This handles the race condition where cached images load before React attaches handlers
    const checkCachedImage = () => {
      const img = originalImageRef.current;
      if (img && img.complete && img.naturalHeight > 0) {
        setIsLoaded(true);
        setIsLoading(false);
      }
    };

    // Use requestAnimationFrame to check after render
    const rafId = requestAnimationFrame(checkCachedImage);

    // Safety timeout: if image hasn't loaded or errored after 15 seconds, show error state
    // This handles edge cases like network stalls where neither onLoad nor onError fires
    const timeoutId = window.setTimeout(() => {
      const img = originalImageRef.current;
      // Only trigger if we're still in loading state and image hasn't completed
      if (img && !img.complete) {
        console.warn('ZoomablePoster: Image load timeout, showing fallback');
        setHasError(true);
        setIsLoading(false);
      }
    }, 15000);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
    };
  }, [posterPath]);

  // Skeleton grace period when posterPath is missing
  useEffect(() => {
    if (!skeletonWhileMissing) {
      setShowMissingSkeleton(false);
      return;
    }

    if (!posterPath) {
      setShowMissingSkeleton(true);
      const timeoutId = window.setTimeout(() => {
        setShowMissingSkeleton(false);
      }, Math.max(0, missingPosterFallbackDelayMs));

      return () => {
        window.clearTimeout(timeoutId);
      };
    }

    setShowMissingSkeleton(false);
  }, [posterPath, skeletonWhileMissing, missingPosterFallbackDelayMs]);

  const handleLoad = useCallback(() => {
    // Use requestAnimationFrame to ensure browser has rendered opacity-0 first
    // This makes the fade-in transition visible even for cached images
    requestAnimationFrame(() => {
      setIsLoaded(true);
      setIsLoading(false);
      // Clear any previous error state (important for retry success after handlePosterError)
      setHasError(false);
    });
  }, []);

  const handleImageError = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    setHasError(true);
    setIsLoading(false);
    
    if (onError) {
      onError(e);
    } else {
      handlePosterError(e);
    }
  }, [onError]);

  const handleToggleZoom = useCallback(() => {
    setIsZoomed(prev => {
      const newZoomed = !prev;
      // Focus management for accessibility
      if (newZoomed) {
        // Focus the zoomed image after transition
        setTimeout(() => {
          zoomedImageRef.current?.focus();
        }, 300);
      } else {
        // Focus the original image after transition
        setTimeout(() => {
          originalImageRef.current?.focus();
        }, 300);
      }
      return newZoomed;
    });
  }, []);

  const handleOverlayClick = useCallback(() => {
    // Close when clicking anywhere in the overlay (background)
    setIsZoomed(false);
  }, []);

  // Handle ESC key to close zoom
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isZoomed) {
        setIsZoomed(false);
      }
    };

    if (isZoomed) {
      document.addEventListener('keydown', handleKeyDown);
      // Prevent body scroll when zoomed
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [isZoomed]);

  // If no poster path and we should show fallback
  if (!posterPath && showFallback) {
    if (showMissingSkeleton) {
      return (
        <div className="relative w-full h-full">
          <div className="absolute inset-0 bg-gradient-to-br from-gray-700 to-gray-800 animate-pulse" />
          <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent" />
        </div>
      );
    }

    return (
      <div className={fallbackClassName}>
        <div className="text-center text-gray-400">
          <Film className="h-16 w-16 mx-auto mb-2 opacity-50" />
          <p className="text-sm font-medium">No Poster</p>
        </div>
      </div>
    );
  }

  // If no poster path and no fallback
  if (!posterPath) {
    return null;
  }

  return (
    <>
      {/* Original poster container */}
      <div ref={originalRef} className="relative w-full h-full">
        {/* Loading skeleton */}
        {isLoading && !hasError && (
          <div className="absolute inset-0 bg-gradient-to-br from-gray-700 to-gray-800 animate-pulse" />
        )}
        
        {/* Actual image */}
        <img
          ref={originalImageRef}
          src={getPosterUrl(posterPath)}
          alt={alt}
          className={`${className} transition-opacity duration-300 ease-in-out ${
            isLoaded && !isFadingOut ? 'opacity-100' : 'opacity-0'
          } hover:brightness-110`}
          onLoad={handleLoad}
          onError={handleImageError}
          onClick={handleToggleZoom}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleToggleZoom();
            }
          }}
          loading="lazy"
          role="button"
          tabIndex={0}
          title="Click to enlarge poster"
          aria-label={`${alt} - Click to enlarge`}
        />
        
        {/* Error fallback */}
        {hasError && showFallback && (
          <div className={`absolute inset-0 ${fallbackClassName}`}>
            <div className="text-center text-gray-400">
              <Film className="h-16 w-16 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">Image Error</p>
            </div>
          </div>
        )}
      </div>

      {/* Zoomed overlay - rendered via Portal to escape container constraints */}
      {createPortal(
        <div
          className={`fixed inset-0 flex items-center justify-center cursor-pointer transition-all duration-500 ease-in-out ${
            isZoomed ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          onClick={handleOverlayClick}
          style={{ 
            zIndex: 999999,
            backgroundColor: isZoomed ? 'rgba(0, 0, 0, 0.5)' : 'transparent'
          }}
        >
          {/* Zoomed image */}
          {isLoaded && !hasError && (
            <img
              ref={zoomedImageRef}
              src={getPosterUrl(posterPath)}
              alt={alt}
              className={`cursor-pointer select-none transition-all duration-500 ease-in-out ${
                isZoomed ? 'scale-100 opacity-100' : 'scale-75 opacity-0'
              }`}
              style={{
                height: '75vh',
                width: 'auto',
                objectFit: 'contain',
                maxWidth: '90vw'
              }}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleZoom();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleToggleZoom();
                }
              }}
              draggable={false}
              role="button"
              tabIndex={isZoomed ? 0 : -1}
              title="Click to close"
              aria-label={`${alt} - Enlarged view, click to close`}
            />
          )}
        </div>,
        document.body
      )}
    </>
  );
};