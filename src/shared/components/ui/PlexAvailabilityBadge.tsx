import React from 'react';
import { Check, Schedule } from './icons';
import { ReadyBadge } from './ReadyBadge';

interface PlexAvailabilityBadgeProps {
  availability?: {
    status: 'full' | 'partial' | 'unavailable' | 'loading';
    availableCount: number;
    totalCount: number;
  };
  // Legacy props for backward compatibility
  isAvailableOnPlex?: boolean;
  isManualOverride?: boolean;
  className?: string;
  variant?: 'badge' | 'earmark';
  /** Earmark only: a watched title turns the green check grey, as on iOS. */
  isWatched?: boolean;
}

// Green for on Plex, grey once watched: the same pair as the iOS earmark
// (Theme.availableColor = green-700, Theme.watchedColor = 50% white = #808080).
const EarmarkFull: React.FC<{ className?: string; isWatched?: boolean }> = ({ className = '', isWatched = false }) => (
  <div
    className={`absolute top-0 right-0 z-[5] w-8 h-8 drop-shadow-md ${className}`}
    data-testid={isWatched ? 'earmark-watched' : 'earmark-on-plex'}
  >
    <div
      className={`absolute inset-0 ${isWatched ? 'bg-[#808080]' : 'bg-green-700'}`}
      style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }}
    />
    <Check className="absolute top-1 right-1 h-3 w-3 text-white drop-shadow-sm" strokeWidth={3} />
  </div>
);

const EarmarkPartial: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`absolute top-0 right-0 z-[5] w-8 h-8 drop-shadow-md ${className}`}>
    <div
      className="absolute inset-0 bg-yellow-500"
      style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }}
    />
    <span className="absolute top-0.5 right-1 text-white text-xs font-bold drop-shadow-sm">◐</span>
  </div>
);

interface EarmarkWantedProps {
  className?: string;
  torrentCount?: number;
  /** 0-4 source health, colours the count on the Ready pill. */
  healthScore?: number;
}

/**
 * Card marker for a wanted request.
 * - No source yet ("Needs a source"): the calm gold corner earmark with a clock.
 * - Sources found ("Ready to download"): the Ready pill, identical to Requests › Queue, so the
 *   one state an admin can act on is impossible to miss (PLX-345).
 */
export const EarmarkWanted: React.FC<EarmarkWantedProps> = ({ className = '', torrentCount, healthScore }) => {
  const hasTorrents = torrentCount !== undefined && torrentCount > 0;

  if (hasTorrents) {
    return (
      <div className={`absolute top-2 right-2 z-10 ${className}`}>
        <ReadyBadge count={torrentCount} healthScore={healthScore} />
      </div>
    );
  }

  return (
    <div className={`absolute top-0 right-0 z-[5] w-8 h-8 drop-shadow-md ${className}`}>
      <div
        className="absolute inset-0 bg-yellow-600"
        style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }}
      />
      <Schedule className="absolute top-0.5 right-0.5 h-4 w-4 text-white drop-shadow-sm" />
    </div>
  );
};

export const PlexAvailabilityBadge: React.FC<PlexAvailabilityBadgeProps> = ({
  availability,
  isAvailableOnPlex,
  isManualOverride = false,
  className = "",
  variant = "badge",
  isWatched = false
}) => {
  // Use new availability logic if provided, otherwise fall back to legacy boolean
  if (availability) {
    if (availability.status === 'unavailable' || availability.status === 'loading') {
      return null;
    }

    if (availability.status === 'full') {
      if (variant === 'earmark') return <EarmarkFull className={className} isWatched={isWatched} />;
      return (
        <div className={`bg-green-900/50 border border-green-600 text-green-300 px-2 py-0.5 rounded text-xs font-bold flex items-center space-x-1 shadow-lg ${className}`}>
          <Check className="h-2.5 w-2.5" />
          <span>On Plex</span>
          {isManualOverride && (
            <div className="w-1 h-1 bg-green-300 rounded-full" title="Manual Override" />
          )}
        </div>
      );
    }

    if (availability.status === 'partial') {
      if (variant === 'earmark') return <EarmarkPartial className={className} />;
      return (
        <div className={`bg-yellow-900/50 border border-yellow-600 text-yellow-300 px-2 py-0.5 rounded text-xs font-bold flex items-center space-x-1 shadow-lg ${className}`}>
          <span>◐ Partial</span>
          {isManualOverride && (
            <div className="w-1 h-1 bg-yellow-300 rounded-full" title="Manual Override" />
          )}
        </div>
      );
    }
  }

  // Legacy fallback
  if (!isAvailableOnPlex) return null;

  if (variant === 'earmark') return <EarmarkFull className={className} isWatched={isWatched} />;
  return (
    <div className={`bg-green-900/50 border border-green-600 text-green-300 px-2 py-0.5 rounded text-xs font-bold flex items-center space-x-1 shadow-lg ${className}`}>
      <Check className="h-2.5 w-2.5" />
      <span>On Plex</span>
      {isManualOverride && (
        <div className="w-1 h-1 bg-green-300 rounded-full" title="Manual Override" />
      )}
    </div>
  );
};