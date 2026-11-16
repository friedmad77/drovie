import React from 'react';
import { DetailHeroSkeleton } from '../detail-hero/DetailHeroSkeleton';
import { useViewportDetection } from '../../hooks/useViewportDetection';

/** Movie page loading state. Desktop pages get the hero layout; drawers and phones keep this one. */
export const SkeletonLoader: React.FC<{ isInDrawer?: boolean }> = ({ isInDrawer = false }) => {
  const { isMobile } = useViewportDetection();
  if (!isMobile && !isInDrawer) return <DetailHeroSkeleton />;
  return (
    <div className="absolute inset-0 bg-plex-black/95 z-20 flex flex-col">
      {/* Backdrop Skeleton */}
      <div className="relative h-64 sm:h-80 overflow-hidden">
        <div className="w-full h-full bg-gradient-to-br from-plex-gray to-plex-dark animate-pulse" />
        <div className="absolute inset-0 bg-gradient-to-t from-plex-dark via-plex-dark/80 to-transparent" />
      </div>

      {/* Content Skeleton */}
      <div className="p-6 -mt-16 relative z-10">
        <div className="flex flex-col sm:flex-row gap-6">
          {/* Poster Skeleton */}
          <div className="flex-shrink-0">
            <div className="w-48 h-72 bg-plex-gray animate-pulse rounded-lg shadow-xl border border-plex-gray-light" />
          </div>

          {/* Movie Info Skeleton */}
          <div className="flex-1 space-y-4">
            {/* Title Skeleton */}
            <div className="space-y-2">
              <div className="h-8 bg-plex-gray animate-pulse rounded w-3/4" />
              <div className="h-5 bg-plex-gray animate-pulse rounded w-1/2" />
            </div>

            {/* Stats Skeleton */}
            <div className="flex flex-wrap gap-4">
              <div className="h-4 bg-plex-gray animate-pulse rounded w-16" />
              <div className="h-4 bg-plex-gray animate-pulse rounded w-12" />
              <div className="h-4 bg-plex-gray animate-pulse rounded w-20" />
              <div className="h-4 bg-plex-gray animate-pulse rounded w-14" />
            </div>

            {/* Genres Skeleton */}
            <div className="flex flex-wrap gap-2">
              <div className="h-8 bg-plex-gray animate-pulse rounded-full w-20" />
              <div className="h-8 bg-plex-gray animate-pulse rounded-full w-16" />
              <div className="h-8 bg-plex-gray animate-pulse rounded-full w-24" />
            </div>

            {/* Director Skeleton */}
            <div className="h-4 bg-plex-gray animate-pulse rounded w-48" />

            {/* Cast Skeleton */}
            <div className="space-y-2">
              <div className="h-4 bg-plex-gray animate-pulse rounded w-16" />
              <div className="h-4 bg-plex-gray animate-pulse rounded w-full" />
            </div>

            {/* Overview Skeleton */}
            <div className="space-y-2">
              <div className="h-5 bg-plex-gray animate-pulse rounded w-20" />
              <div className="space-y-2">
                <div className="h-4 bg-plex-gray animate-pulse rounded w-full" />
                <div className="h-4 bg-plex-gray animate-pulse rounded w-full" />
                <div className="h-4 bg-plex-gray animate-pulse rounded w-3/4" />
              </div>
            </div>

            {/* Button Skeleton */}
            <div className="pt-4">
              <div className="h-12 bg-plex-gray animate-pulse rounded w-full" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};