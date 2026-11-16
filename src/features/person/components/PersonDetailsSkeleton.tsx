/**
 * PersonDetailsSkeleton
 *
 * Loading skeleton for the Person Details page.
 * Matches the layout of the actual content for smooth transitions.
 * Supports both page and drawer modes.
 */

import React from 'react';
import { DetailHeroSkeleton } from '../../../shared/components/detail-hero/DetailHeroSkeleton';
import { useViewportDetection } from '../../../shared/hooks/useViewportDetection';

interface PersonDetailsSkeletonProps {
  /** Whether rendering inside a drawer (mobile layout) */
  isInDrawer?: boolean;
}

export const PersonDetailsSkeleton: React.FC<PersonDetailsSkeletonProps> = ({
  isInDrawer = false,
}) => {
  const { isMobile } = useViewportDetection();
  // Desktop pages get the hero layout, like the movie and show pages.
  if (!isMobile && !isInDrawer) return <DetailHeroSkeleton variant="person" />;

  // Mobile drawer layout - square hero with name overlay
  if (isInDrawer) {
    return (
      <div className="min-h-screen bg-[#1a1a1a]">
        {/* Square profile image skeleton with gradient overlay */}
        <div className="relative -mx-4 sm:-mx-6 mb-4 aspect-square bg-gray-800 animate-pulse">
          {/* Gradient overlay */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(to bottom, transparent 0%, transparent 40%, rgba(17, 24, 39, 0.5) 60%, rgba(17, 24, 39, 0.8) 80%, rgb(17, 24, 39) 95%)',
            }}
          />
          {/* Name and metadata at bottom */}
          <div className="absolute bottom-0 left-0 right-0 flex flex-col items-center pb-4 px-4">
            <div className="h-9 w-48 bg-gray-700/50 rounded animate-pulse" />
            <div className="flex items-center gap-2 mt-2">
              <div className="h-5 w-16 bg-gray-700/50 rounded-full animate-pulse" />
              <div className="h-5 w-24 bg-gray-700/50 rounded animate-pulse" />
            </div>
          </div>
        </div>

        {/* Biography skeleton */}
        <div className="px-4 sm:px-6 pb-4 space-y-2">
          <div className="h-4 w-full bg-gray-700/50 rounded animate-pulse" />
          <div className="h-4 w-5/6 bg-gray-700/50 rounded animate-pulse" />
          <div className="h-4 w-4/6 bg-gray-700/50 rounded animate-pulse" />
        </div>

        <div className="px-4 md:px-8 lg:px-12 max-w-7xl mx-auto pb-12">
          {/* Known For section skeleton */}
          <div className="mt-6">
            <div className="flex items-center space-x-3 mb-4">
              <div className="h-6 w-6 bg-gray-700/50 rounded animate-pulse" />
              <div className="h-6 w-28 bg-gray-700/50 rounded animate-pulse" />
            </div>
            <div className="flex gap-3 overflow-hidden">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex-shrink-0 w-28">
                  <div className="aspect-[2/3] bg-gray-700/50 rounded-lg animate-pulse" />
                  <div className="h-4 w-full bg-gray-700/50 rounded animate-pulse mt-2" />
                </div>
              ))}
            </div>
          </div>

          {/* Filmography section skeleton */}
          <div className="mt-6">
            <div className="flex items-center space-x-3 mb-3">
              <div className="h-5 w-5 bg-gray-700/50 rounded animate-pulse" />
              <div className="h-5 w-28 bg-gray-700/50 rounded animate-pulse" />
            </div>

            {/* Filters */}
            <div className="flex gap-2 mb-4">
              <div className="h-9 w-28 bg-gray-700/50 rounded-full animate-pulse" />
              <div className="h-9 w-36 bg-gray-700/50 rounded-lg animate-pulse" />
            </div>

            {/* Timeline entries */}
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex gap-3 items-start">
                  <div className="w-12 h-5 bg-gray-700/50 rounded animate-pulse flex-shrink-0" />
                  <div className="w-10 h-[60px] bg-gray-700/50 rounded animate-pulse flex-shrink-0" />
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <div className="h-5 w-3/4 bg-gray-700/50 rounded animate-pulse" />
                    <div className="h-4 w-1/2 bg-gray-700/50 rounded animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Desktop page layout
  return (
    <div className="min-h-screen bg-[#1a1a1a]">
      {/* Backdrop placeholder */}
      <div className="absolute inset-x-0 top-0 h-[60vh] bg-gradient-to-b from-gray-800/30 to-[#1a1a1a] animate-pulse" />

      <div className="relative z-10 pt-24 px-4 md:px-8 lg:px-12 max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row gap-8">
          {/* Profile photo skeleton */}
          <div className="flex-shrink-0 w-48 md:w-64">
            <div className="aspect-[2/3] bg-gray-700/50 rounded-lg animate-pulse" />
          </div>

          {/* Info skeleton */}
          <div className="flex-1 space-y-4">
            {/* Name */}
            <div className="h-10 w-3/4 bg-gray-700/50 rounded animate-pulse" />

            {/* Department badge */}
            <div className="h-6 w-32 bg-gray-700/50 rounded-full animate-pulse" />

            {/* Birth info */}
            <div className="h-5 w-48 bg-gray-700/50 rounded animate-pulse" />

            {/* Biography */}
            <div className="space-y-2 pt-4">
              <div className="h-4 w-full bg-gray-700/50 rounded animate-pulse" />
              <div className="h-4 w-5/6 bg-gray-700/50 rounded animate-pulse" />
              <div className="h-4 w-4/6 bg-gray-700/50 rounded animate-pulse" />
            </div>
          </div>
        </div>

        {/* Known For section skeleton */}
        <div className="mt-12">
          <div className="h-8 w-40 bg-gray-700/50 rounded animate-pulse mb-4" />
          <div className="flex gap-4 overflow-hidden">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex-shrink-0 w-32">
                <div className="aspect-[2/3] bg-gray-700/50 rounded-lg animate-pulse" />
                <div className="h-4 w-full bg-gray-700/50 rounded animate-pulse mt-2" />
              </div>
            ))}
          </div>
        </div>

        {/* Filmography section skeleton */}
        <div className="mt-12 pb-12">
          <div className="h-8 w-40 bg-gray-700/50 rounded animate-pulse mb-4" />

          {/* Filters */}
          <div className="flex gap-4 mb-6">
            <div className="h-10 w-32 bg-gray-700/50 rounded-full animate-pulse" />
            <div className="h-10 w-40 bg-gray-700/50 rounded animate-pulse" />
          </div>

          {/* Timeline entries */}
          <div className="space-y-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="flex gap-4 items-start">
                <div className="w-16 h-5 bg-gray-700/50 rounded animate-pulse" />
                <div className="w-12 h-16 bg-gray-700/50 rounded animate-pulse" />
                <div className="flex-1 space-y-2">
                  <div className="h-5 w-3/4 bg-gray-700/50 rounded animate-pulse" />
                  <div className="h-4 w-1/2 bg-gray-700/50 rounded animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

PersonDetailsSkeleton.displayName = 'PersonDetailsSkeleton';
