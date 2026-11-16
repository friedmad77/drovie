import React from 'react';
import { Skeleton } from './Skeleton';
import { DetailHeroSkeleton } from '../detail-hero/DetailHeroSkeleton';
import { useViewportDetection } from '../../hooks/useViewportDetection';

/** Show page loading state. Desktop pages get the hero layout; drawers and phones keep this one. */
export const TVShowDetailsSkeleton: React.FC<{ isInDrawer?: boolean }> = ({ isInDrawer = false }) => {
  const { isMobile } = useViewportDetection();
  if (!isMobile && !isInDrawer) return <DetailHeroSkeleton />;
  return (
    <div className="min-h-screen bg-plex-dark text-white">
      <div className="relative">
        {/* Hero backdrop skeleton */}
        <div className="relative w-full h-[60vh] bg-gradient-to-b from-gray-800 to-gray-900">
          <Skeleton className="absolute inset-0 w-full h-full" variant="rectangular" />
          <div className="absolute inset-0 bg-gradient-to-t from-plex-dark via-transparent to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-plex-dark/90 via-plex-dark/60 to-transparent" />
        </div>

        {/* Content overlay */}
        <div className="absolute bottom-0 left-0 right-0 p-6 lg:p-8">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col lg:flex-row gap-8">
              {/* Poster skeleton */}
              <div className="flex-shrink-0">
                <Skeleton 
                  className="aspect-[2/3] w-48 lg:w-64" 
                  variant="rectangular" 
                />
              </div>

              {/* Details skeleton */}
              <div className="flex-1 space-y-4 lg:pt-8">
                {/* Title */}
                <Skeleton className="h-8 lg:h-12 w-3/4" variant="text" />
                
                {/* Subtitle/tagline */}
                <Skeleton className="h-5 w-1/2" variant="text" />
                
                {/* Metadata row */}
                <div className="flex flex-wrap items-center gap-4">
                  <Skeleton className="h-4 w-16" variant="text" />
                  <Skeleton className="h-4 w-20" variant="text" />
                  <Skeleton className="h-4 w-24" variant="text" />
                  <Skeleton className="h-4 w-18" variant="text" />
                </div>

                {/* Rating and badges */}
                <div className="flex items-center gap-4">
                  <Skeleton className="h-6 w-20" variant="text" />
                  <Skeleton className="h-6 w-16" variant="rectangular" />
                  <Skeleton className="h-6 w-24" variant="rectangular" />
                </div>

                {/* Genres */}
                <div className="flex flex-wrap gap-2">
                  <Skeleton className="h-7 w-16" variant="rectangular" />
                  <Skeleton className="h-7 w-20" variant="rectangular" />
                  <Skeleton className="h-7 w-18" variant="rectangular" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main content skeleton */}
      <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8">
        <div className="flex flex-col lg:flex-row gap-8">
          {/* Left column - Show details */}
          <div className="flex-1 space-y-6">
            {/* Overview */}
            <div className="space-y-3">
              <Skeleton className="h-6 w-20" variant="text" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" variant="text" />
                <Skeleton className="h-4 w-full" variant="text" />
                <Skeleton className="h-4 w-3/4" variant="text" />
              </div>
            </div>

            {/* Cast section */}
            <div className="space-y-3">
              <Skeleton className="h-6 w-16" variant="text" />
              <div className="flex flex-wrap gap-3">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="flex items-center space-x-3 bg-white/5 rounded-lg p-3 border border-white/10">
                    <Skeleton className="w-12 h-12" variant="circular" />
                    <div className="space-y-1">
                      <Skeleton className="h-4 w-24" variant="text" />
                      <Skeleton className="h-3 w-20" variant="text" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Networks section */}
            <div className="space-y-3">
              <Skeleton className="h-6 w-20" variant="text" />
              <div className="flex flex-wrap gap-3">
                {Array.from({ length: 2 }, (_, i) => (
                  <div key={i} className="flex items-center space-x-2 bg-white/10 rounded-lg px-3 py-2 border border-white/20">
                    <Skeleton className="w-8 h-6" variant="rectangular" />
                    <Skeleton className="h-4 w-16" variant="text" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right column - Seasons */}
          <div className="flex-1 lg:max-w-md">
            <TVShowSeasonsSkeleton />
          </div>
        </div>
      </div>
    </div>
  );
};

export const TVShowSeasonsSkeleton: React.FC = () => {
  return (
    <div className="space-y-4">
      <Skeleton className="h-6 w-24" variant="text" />
      
      {/* Season items */}
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="border border-white/10 rounded-lg bg-white/5">
          <div className="p-4 flex items-center justify-between">
            <div className="flex items-center space-x-4 flex-1">
              {/* Season checkbox */}
              <Skeleton className="w-5 h-5" variant="rectangular" />
              
              {/* Season poster */}
              <Skeleton className="w-16 h-20 aspect-[2/3]" variant="rectangular" />
              
              {/* Season info */}
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-32" variant="text" />
                <Skeleton className="h-4 w-24" variant="text" />
                <Skeleton className="h-4 w-20" variant="text" />
              </div>
            </div>
            
            {/* Expand arrow */}
            <Skeleton className="w-5 h-5" variant="rectangular" />
          </div>
        </div>
      ))}
    </div>
  );
};