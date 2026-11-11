import React from 'react';

export const SearchSkeleton: React.FC = () => {
  return (
    <div className="responsive-media-grid-compact">
      {Array.from({ length: 20 }).map((_, i) => (
        <div key={i} className="animate-pulse">
          {/* Movie Poster Skeleton */}
          <div className="bg-plex-gray rounded-lg aspect-[2/3] mb-3 shadow-lg"></div>
          
          {/* Movie Title Skeleton */}
          <div className="space-y-2">
            <div className="h-4 bg-plex-gray rounded w-full"></div>
            <div className="h-4 bg-plex-gray rounded w-3/4"></div>
          </div>
          
          {/* Rating and Year Skeleton */}
          <div className="flex items-center space-x-2 mt-2">
            <div className="h-3 bg-plex-gray rounded w-8"></div>
            <div className="h-3 bg-plex-gray rounded w-10"></div>
          </div>
          
          {/* Action Button Skeleton */}
          <div className="mt-3">
            <div className="h-9 bg-plex-gray rounded w-full"></div>
          </div>
        </div>
      ))}
    </div>
  );
};