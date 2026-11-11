import React from 'react';
import type { BulkOperation } from '../../../../shared/utils/apiTypes';
import { Card } from '../../../../shared/components/ui/Card';
import { TVShowGroupingCard } from '../TVShowGroupingCard';

/**
 * TV Show Groupings Section Component
 *
 * Displays TV show season groupings where all episodes have aired.
 * Allows users to:
 * - View season pack options
 * - Toggle between season pack and individual episode modes
 * - Include/exclude entire season groupings from transfers
 *
 * Extracted from BulkTorrentSearch component as part of PLX-176 refactoring.
 */

export interface BulkSearchTVGroupingsProps {
  operation: BulkOperation;
  excludedGroupings: Set<string>;
  onToggleGroupingExclusion: (key: string) => void;
  onOpenSeasonPackModal: (key: string) => void;
  onToggleMode: (groupingKey: string, currentMode: 'season_pack' | 'individual') => void;
}

export const BulkSearchTVGroupings: React.FC<BulkSearchTVGroupingsProps> = ({
  operation,
  excludedGroupings,
  onToggleGroupingExclusion,
  onOpenSeasonPackModal,
  onToggleMode
}) => {
  // Filter to only show groupings where all episodes have aired
  const completeGroupings = operation.tvGroupings
    ? Object.entries(operation.tvGroupings).filter(
        ([, grouping]) => grouping.allEpisodesAired
      )
    : [];

  // Don't render if no complete groupings
  if (completeGroupings.length === 0) {
    return null;
  }

  return (
    <Card className="p-6">
      <h3 className="text-lg font-semibold text-white mb-4">
        📺 TV Show Groupings ({completeGroupings.length})
      </h3>
      <p className="text-sm text-gray-400 mb-4">
        Episodes grouped by show and season. Season packs are automatically selected when all episodes have aired.
      </p>
      {completeGroupings.map(([key, grouping]) => (
        <TVShowGroupingCard
          key={key}
          grouping={grouping}
          groupingKey={key}
          onSelectSeasonPack={onOpenSeasonPackModal}
          onToggleMode={onToggleMode}
          isExcluded={excludedGroupings.has(key)}
          onToggleExclusion={onToggleGroupingExclusion}
        />
      ))}
    </Card>
  );
};
