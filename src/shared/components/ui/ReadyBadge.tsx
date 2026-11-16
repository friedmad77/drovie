import React from 'react';
import { Download } from './icons';
import { SignalStrength } from './SignalStrength';

interface ReadyBadgeProps {
  /** Number of sources found. The count chip is hidden when 0 or missing. */
  count?: number;
  /** 0-4 source health, colours the count. */
  healthScore?: number;
  className?: string;
}

/**
 * "Ready" pill for a wanted request that has a source to download: the one card state
 * an admin can act on straight away. It is the same pill everywhere (Requests › Queue,
 * Home "Your Requests", the episode and show stacks), so the card reads the same on
 * every surface (PLX-345).
 *
 * It is deliberately louder than the calm states around it: a word instead of the small
 * corner earmark that "Needs a source" keeps, a solid green with a soft glow, and the same
 * slow highlight sweep as the Home queue card (.badge-shine, off under reduced motion).
 */
export const ReadyBadge: React.FC<ReadyBadgeProps> = ({ count, healthScore = 0, className = '' }) => (
  <div
    data-testid="ready-badge"
    className={`relative flex items-center space-x-1 rounded border border-green-400 bg-green-800/90 px-2 py-0.5 text-xs font-bold text-white shadow-[0_0_12px_rgba(34,197,94,0.55)] backdrop-blur-sm ${className}`}
  >
    {/* The sweep sits in its own clipped layer so the count's tooltip is never clipped. */}
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded">
      <span className="badge-shine absolute inset-0" />
    </span>
    <Download className="relative h-3 w-3" />
    <span className="relative">Ready</span>
    {count !== undefined && count > 0 && (
      <span className="relative ml-1.5 flex items-center space-x-1">
        <span className="h-3 w-px bg-green-300/60" />
        <SignalStrength strength={healthScore} count={count} size="sm" />
      </span>
    )}
  </div>
);

ReadyBadge.displayName = 'ReadyBadge';
