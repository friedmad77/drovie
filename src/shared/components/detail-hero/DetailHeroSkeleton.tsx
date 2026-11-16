import React from 'react';
import { Skeleton } from '../ui/Skeleton';

/**
 * Loading state for the desktop detail pages (movie, show, season, person),
 * laid out like DetailHero and the content card under it so nothing jumps when
 * the real page arrives (PLX-315): a full-bleed hero under the app header with the
 * round back button in the top left, the title block in the bottom left, and the
 * 1680px content card with side gutters.
 *
 * Phones and drawers keep their own skeletons, as they keep their own layouts.
 */
interface DetailHeroSkeletonProps {
  /** `person` swaps the action row for a round portrait and a list of facts. */
  variant?: 'media' | 'person';
}

const Line: React.FC<{ className: string }> = ({ className }) => (
  <Skeleton className={className} variant="text" />
);

export const DetailHeroSkeleton: React.FC<DetailHeroSkeletonProps> = ({ variant = 'media' }) => {
  const person = variant === 'person';
  return (
    <div className="min-h-screen bg-plex-black" data-testid="detail-hero-skeleton" aria-busy="true" aria-label="Loading">
      {/* Hero: same height floor as DetailHero */}
      <div className="relative flex w-full flex-col justify-end overflow-hidden min-h-[calc(var(--app-header-offset,0px)+clamp(460px,min(80vh,62vw),880px))]">
        <div className="absolute inset-x-0 bottom-0 top-[var(--app-header-offset,0px)] [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
          <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-plex-gray/40 via-plex-dark to-plex-black" />
          <div className="absolute inset-y-0 left-0 w-full max-w-[56rem] bg-gradient-to-r from-black/60 via-black/20 to-transparent" />
        </div>

        {/* Round back button, where the real one sits */}
        <div className="absolute inset-x-0 top-[calc(var(--app-header-offset,0px)+1rem)] z-10">
          <div className="mx-auto max-w-[1680px] px-6 xl:px-8">
            <Skeleton className="h-10 w-10 border border-white/10" variant="circular" />
          </div>
        </div>

        {/* Title block */}
        <div className="relative pt-40">
          <div className="mx-auto flex max-w-[1680px] items-end justify-between gap-8 px-6 pb-20 xl:px-8 xl:pb-24">
            <div className="min-w-0 max-w-3xl flex-1">
              <Line className="mb-4 h-14 w-72 xl:h-16 xl:w-80" />
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Line className="h-4 w-14" />
                <Line className="h-4 w-36" />
                {!person && <Line className="h-5 w-12" />}
              </div>
              <div className="max-w-[30rem] space-y-2">
                <Line className="h-4 w-full" />
                <Line className="h-4 w-11/12" />
                {person && <Line className="h-4 w-3/4" />}
              </div>
              {!person && (
                <>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <Line className="h-4 w-10" />
                    <Line className="h-4 w-12" />
                    <Line className="h-4 w-12" />
                    <Line className="h-5 w-10" />
                    <Line className="h-5 w-20" />
                  </div>
                  <div className="mt-5 flex items-center gap-3">
                    <Skeleton className="h-10 w-28 rounded-md" />
                    {Array.from({ length: 4 }, (_, i) => (
                      <Skeleton key={i} className="h-10 w-10" variant="circular" />
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="hidden flex-shrink-0 flex-col items-end gap-5 lg:flex">
              {person ? (
                <>
                  <Skeleton className="h-36 w-36 xl:h-44 xl:w-44" variant="circular" />
                  <div className="w-56 space-y-2">
                    <Line className="h-4 w-full" />
                    <Line className="h-4 w-4/5" />
                    <Line className="h-4 w-2/3" />
                  </div>
                </>
              ) : (
                <div className="flex w-60 flex-col items-end space-y-2">
                  <Line className="h-4 w-full" />
                  <Line className="h-4 w-2/3" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Content card, matching the detail pages */}
      <div className="relative z-20 mx-auto -mt-12 w-[calc(100%-3rem)] max-w-[1680px] rounded-t-3xl border-t border-white/10 bg-white/[0.05] px-4 pb-8 pt-2 shadow-2xl backdrop-blur-2xl sm:px-6 lg:px-8 xl:w-[calc(100%-4rem)]">
        <div className="space-y-10 px-0 py-10 lg:px-8">
          <SectionSkeleton>
            <div className="flex gap-4 overflow-hidden">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="w-32 flex-shrink-0">
                  {person ? (
                    <Skeleton className="aspect-[2/3] w-full rounded-lg" />
                  ) : (
                    <Skeleton className="h-48 w-full" variant="circular" />
                  )}
                  <Line className="mx-auto mt-3 h-4 w-24" />
                  <Line className="mx-auto mt-1.5 h-3 w-16" />
                </div>
              ))}
            </div>
          </SectionSkeleton>
          <SectionSkeleton>
            <div className="flex gap-4 overflow-hidden">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="aspect-[2/3] w-40 flex-shrink-0 rounded-lg" />
              ))}
            </div>
          </SectionSkeleton>
        </div>
      </div>
    </div>
  );
};
DetailHeroSkeleton.displayName = 'DetailHeroSkeleton';

/** A shelf heading (icon, title and the orange rule) over its row. */
const SectionSkeleton: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div>
    <div className="mb-4 flex items-center gap-3">
      <Skeleton className="h-6 w-6" />
      <Line className="h-7 w-32" />
      <div className="h-px flex-1 bg-gradient-to-r from-plex-orange/30 to-transparent" />
    </div>
    {children}
  </div>
);
