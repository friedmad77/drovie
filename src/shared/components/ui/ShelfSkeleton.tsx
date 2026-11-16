import React from 'react';

/**
 * Loading placeholders for the poster shelves on Home and Discover (PLX-319).
 *
 * Each piece is sized like the real thing so nothing moves when data arrives:
 * a card is the 2/3 poster plus the three text lines under it (title, year,
 * ratings: 20 + 16 + 24px with `space-y-1`), the row keeps the loaded row's
 * `pt-1 px-1 pb-2`, and the 12px under it stands in for the shelf scrollbar.
 */

/** One poster card: same width, poster box and text block as the real cards. */
export const PosterCardSkeleton: React.FC = () => (
  <div className="flex-shrink-0 w-36 sm:w-44 animate-pulse" aria-hidden="true">
    <div className="aspect-[2/3] rounded-lg border border-plex-gray bg-plex-gray/60" />
    <div className="pt-2 space-y-1">
      <div className="flex h-5 items-center"><div className="h-3.5 w-4/5 rounded bg-plex-gray/60" /></div>
      <div className="flex h-4 items-center"><div className="h-3 w-1/3 rounded bg-plex-gray/60" /></div>
      <div className="flex h-6 items-center"><div className="h-3 w-1/2 rounded bg-plex-gray/60" /></div>
    </div>
  </div>
);
PosterCardSkeleton.displayName = 'PosterCardSkeleton';

/** A row of poster cards, laid out like a loaded horizontal shelf. */
export const ShelfRowSkeleton: React.FC<{ count?: number }> = ({ count = 12 }) => (
  <div>
    <div className="flex gap-3 sm:gap-4 overflow-hidden pb-2 pt-1 px-1">
      {Array.from({ length: count }, (_, i) => <PosterCardSkeleton key={i} />)}
    </div>
    {/* The shelf scrollbar's space (mt-2 + h-1) */}
    <div className="mt-2 h-1" />
  </div>
);
ShelfRowSkeleton.displayName = 'ShelfRowSkeleton';

/** A whole shelf before its title is known: heading bar, orange rule, row. */
export const ShelfSkeleton: React.FC<{ count?: number }> = ({ count }) => (
  <div className="mb-8" aria-hidden="true">
    <div className="mb-4 sm:mb-6 flex items-center space-x-2 sm:space-x-3">
      <div className="flex h-6 sm:h-8 items-center space-x-1.5 sm:space-x-2 animate-pulse">
        <div className="h-5 w-5 sm:h-6 sm:w-6 rounded bg-plex-gray/60" />
        <div className="h-5 sm:h-6 w-40 sm:w-56 rounded bg-plex-gray/60" />
      </div>
      <div className="flex-1 h-px bg-gradient-to-r from-plex-orange/30 to-transparent" />
    </div>
    <ShelfRowSkeleton count={count} />
  </div>
);
ShelfSkeleton.displayName = 'ShelfSkeleton';

/** Home or Discover while its section settings load: a few shelves in a column. */
export const ShelfPageSkeleton: React.FC<{ shelves?: number }> = ({ shelves = 3 }) => (
  <div className="space-y-8" data-testid="shelf-page-skeleton" aria-busy="true" aria-label="Loading">
    {Array.from({ length: shelves }, (_, i) => <ShelfSkeleton key={i} />)}
  </div>
);
ShelfPageSkeleton.displayName = 'ShelfPageSkeleton';
