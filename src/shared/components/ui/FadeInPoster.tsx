import React, { useState, useCallback, useEffect } from 'react';
import { Film } from './icons';
import { handlePosterError } from '../../utils/posterUtils';
import { imageLoader } from '../../utils/imageLoader';

interface FadeInPosterProps {
  posterPath: string | null;
  alt: string;
  className?: string;
  fallbackClassName?: string;
  onError?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
  showFallback?: boolean;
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
 * Reusable poster component with smooth fade-in animation
 * Handles loading states and provides consistent poster display across the app
 */
export const FadeInPoster: React.FC<FadeInPosterProps> = ({
  posterPath,
  alt,
  className = "w-full h-full object-cover",
  fallbackClassName = "w-full h-full bg-gradient-to-br from-plex-gray to-plex-black flex items-center justify-center",
  onError,
  showFallback = true,
  skeletonWhileMissing = false,
  missingPosterFallbackDelayMs = 1200
}) => {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [imageUrl, setImageUrl] = useState<string>('');
  const [showMissingSkeleton, setShowMissingSkeleton] = useState(false);
  

  // Use shared image loader when posterPath changes
  useEffect(() => {
    if (!posterPath) {
      setIsLoaded(false);
      setHasError(false);
      // If posterPath is missing (likely awaiting enrichment), optionally show a
      // skeleton briefly to avoid a "late shimmer" flash when the poster arrives.
      setIsLoading(false);
      setImageUrl('');
      return;
    }

    let cancelled = false;
    setIsLoaded(false);
    setHasError(false);
    setIsLoading(true);

    // Use shared image loader - this coordinates requests across all instances
    imageLoader.loadImage(posterPath)
      .then(result => {
        if (cancelled) return; // Component unmounted or posterPath changed

        if (result.success) {
          setImageUrl(result.url);
          // Don't set isLoaded here - wait for actual img onLoad event
          // This ensures the fade-in happens after the image is rendered
          setIsLoading(false);
        } else {
          setHasError(true);
          setIsLoading(false);

          // Call custom error handler if provided
          if (onError) {
            // Create a proper mock event for the error handler
            const mockEvent = {
              target: { src: result.url } as HTMLImageElement,
              currentTarget: { src: result.url } as HTMLImageElement,
              nativeEvent: new Event('error'),
              bubbles: false,
              cancelable: false,
              defaultPrevented: false,
              eventPhase: 0,
              isTrusted: false,
              preventDefault: () => {},
              isDefaultPrevented: () => false,
              stopPropagation: () => {},
              isPropagationStopped: () => false,
              persist: () => {},
              timeStamp: Date.now(),
              type: 'error'
            } as React.SyntheticEvent<HTMLImageElement>;
            onError(mockEvent);
          }
        }
      })
      .catch(() => {
        if (cancelled) return;
        setHasError(true);
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [posterPath, onError]);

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

  // Image load handler with minimum delay to ensure fade-in is visible
  const handleLoad = useCallback(() => {
    // Small delay ensures fade-in animation is visible even for cached images
    setTimeout(() => {
      setIsLoaded(true);
      setIsLoading(false);
      // Clear any previous error state (important for retry success after handlePosterError)
      setHasError(false);
    }, 50); // 50ms minimum delay for smooth fade-in
  }, []);

  // Image error handler - fallback for any remaining edge cases
  const handleImageError = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    setHasError(true);
    setIsLoading(false);
    
    if (onError) {
      onError(e);
    } else {
      handlePosterError(e);
    }
  }, [onError]);

  // If no poster path and we should show fallback
  if (!posterPath && showFallback) {
    if (showMissingSkeleton) {
      return (
        <div className="relative w-full h-full">
          <div className={className} aria-hidden="true" />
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
    <div className="relative w-full h-full">
      {/* Until the <img> exists, an empty box with the image's own classes holds its
          size, so a card keeps its poster's height while the poster loads (PLX-319).
          The skeleton and error fallback below are absolute and need something to fill. */}
      {!imageUrl && <div className={className} aria-hidden="true" />}

      {/* Loading skeleton - shown while image is loading */}
      {isLoading && !hasError && (
        <div className="absolute inset-0 bg-gradient-to-br from-gray-700 to-gray-800 animate-pulse" />
      )}
      
      {/* Actual image with fade-in animation */}
      {imageUrl && (
        <img
          key={posterPath} // Re-render when posterPath changes
          src={imageUrl}
          alt={alt}
          className={`${className} transition-opacity duration-1000 ease-in-out ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
          onLoad={handleLoad}
          onError={handleImageError}
          loading="lazy" // Enable native lazy loading
        />
      )}
      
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
  );
};