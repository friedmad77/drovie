import React from 'react';

interface MovieCardSkeletonProps {
  className?: string;
}

export const MovieCardSkeleton: React.FC<MovieCardSkeletonProps> = ({ className = '' }) => {
  return (
    <div className={`group flex flex-col ${className}`}>
      {/* Poster skeleton */}
      <div className="relative overflow-hidden rounded-lg border border-plex-gray shadow-lg bg-plex-dark">
        <div className="aspect-[2/3] relative overflow-hidden bg-gray-700 animate-pulse">
          {/* Placeholder content */}
          <div className="w-full h-full bg-gradient-to-br from-gray-700 to-gray-800"></div>
          
          {/* Shimmer effect */}
          <div className="absolute inset-0 -translate-x-full animate-[shimmer_2s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent"></div>
        </div>
      </div>

      {/* Movie details skeleton */}
      <div className="pt-2 space-y-1">
        {/* Title skeleton */}
        <div className="h-4 bg-gray-700 rounded animate-pulse"></div>
        
        {/* Year and rating skeleton */}
        <div className="flex items-center space-x-2">
          <div className="h-3 w-12 bg-gray-700 rounded animate-pulse"></div>
          <div className="h-3 w-1 bg-gray-700 rounded animate-pulse"></div>
          <div className="h-3 w-8 bg-gray-700 rounded animate-pulse"></div>
        </div>
        
        {/* Rating stars skeleton */}
        <div className="flex items-center space-x-2">
          <div className="h-3 w-16 bg-gray-700 rounded animate-pulse"></div>
          <div className="h-3 w-12 bg-gray-700 rounded animate-pulse"></div>
        </div>
      </div>
        
      {/* Button skeleton */}
      <div className="mt-2">
        <div className="h-8 bg-gray-700 rounded animate-pulse"></div>
      </div>
    </div>
  );
};

// Grid of skeleton loaders
interface MovieSkeletonGridProps {
  count?: number;
  className?: string;
  gridClassName?: string;
}

export const MovieSkeletonGrid: React.FC<MovieSkeletonGridProps> = ({ count = 20, className = '', gridClassName = 'responsive-media-grid' }) => {
  return (
    <div className={`${gridClassName} ${className}`}>
      {Array.from({ length: count }, (_, index) => (
        <MovieCardSkeleton key={`skeleton-${index}`} />
      ))}
    </div>
  );
};