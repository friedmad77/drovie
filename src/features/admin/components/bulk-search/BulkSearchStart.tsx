import React from 'react';
import { Card } from '../../../../shared/components/ui/Card';
import { Button } from '../../../../shared/components/ui/Button';

/**
 * Start Bulk Search Card Component
 *
 * Displays the initial card prompting the user to start a new bulk search operation.
 * Shows a description of what the bulk search does and provides a button to initiate.
 *
 * Extracted from BulkTorrentSearch component as part of PLX-176 refactoring.
 */

export interface BulkSearchStartProps {
  loading: boolean;
  onStartSearch: () => void;
}

export const BulkSearchStart: React.FC<BulkSearchStartProps> = ({
  loading,
  onStartSearch
}) => {
  return (
    <Card className="p-6">
      <h2 className="text-xl font-semibold text-white mb-4">
        Start New Bulk Search
      </h2>
      <p className="text-gray-400 mb-6">
        This will search for torrents for all pending and wanted requests,
        automatically selecting the best match based on quality, seeders, and file size.
      </p>
      <Button
        onClick={onStartSearch}
        disabled={loading}
        className="bg-blue-600 hover:bg-blue-700"
      >
        {loading ? 'Searching...' : 'Start Bulk Search'}
      </Button>
    </Card>
  );
};
