import React, { useState, useCallback, useEffect, useRef } from 'react';

interface FadeInImageProps {
  src: string;
  alt: string;
  className?: string;
  onError?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
  fallbackSrc?: string;
}

/**
 * Reusable image component with smooth fade-in animation
 * Handles loading states and provides consistent image display across the app
 */
export const FadeInImage: React.FC<FadeInImageProps> = ({
  src,
  alt,
  className = "w-full h-full object-cover",
  onError,
  fallbackSrc
}) => {
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const imgRef = useRef<HTMLImageElement>(null);

  // Reset and check for cached images when src changes
  useEffect(() => {
    setIsLoaded(false);
    setIsLoading(true);

    // Check if image is already cached/loaded after render
    const checkCachedImage = () => {
      const img = imgRef.current;
      if (img && img.complete && img.naturalHeight > 0) {
        setIsLoaded(true);
        setIsLoading(false);
      }
    };

    const rafId = requestAnimationFrame(checkCachedImage);
    return () => cancelAnimationFrame(rafId);
  }, [src]);

  const handleLoad = useCallback(() => {
    setIsLoaded(true);
    setIsLoading(false);
  }, []);

  const handleImageError = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    setIsLoading(false);
    
    if (onError) {
      onError(e);
    } else if (fallbackSrc) {
      e.currentTarget.src = fallbackSrc;
    }
  }, [onError, fallbackSrc]);

  return (
    <div className="relative w-full h-full">
      {/* Loading skeleton - shown while image is loading */}
      {isLoading && (
        <div className="absolute inset-0 bg-gradient-to-br from-gray-700 to-gray-800 animate-pulse rounded-full" />
      )}
      
      {/* Actual image with fade-in animation */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className={`${className} transition-opacity duration-500 ${
          isLoaded ? 'opacity-100' : 'opacity-0'
        }`}
        onLoad={handleLoad}
        onError={handleImageError}
        loading="lazy"
      />
    </div>
  );
};