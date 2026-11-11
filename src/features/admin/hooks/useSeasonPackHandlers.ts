import { useCallback } from 'react';
import { apiClient } from '../../../shared/utils/apiClient';
import type { BulkOperation } from '../../../shared/utils/apiTypes';

/**
 * Custom hook for season pack selection and mode toggling
 *
 * Provides handlers for managing season pack behavior in bulk operations:
 * - Selecting specific season pack torrents
 * - Toggling between season pack and individual episode modes
 *
 * These handlers interact with the API and trigger operation refresh to update UI.
 *
 * Extracted from BulkTorrentSearch component as part of PLX-176 Phase 3 refactoring.
 */
export const useSeasonPackHandlers = (
  operation: BulkOperation | null,
  refreshOperation: () => Promise<void | BulkOperation | undefined>,
  showToast: (message: string, type: 'success' | 'error' | 'warning', duration: number) => void
) => {
  /**
   * Handle selecting a specific season pack torrent for a grouping
   */
  const handleSelectSeasonPack = useCallback(
    async (groupingKey: string, torrentIndex: number) => {
      if (!operation) return;

      try {
        await apiClient.updateSeasonPackSelection(operation.id, groupingKey, torrentIndex);
        await refreshOperation();
      } catch (error) {
        console.error('Failed to update season pack selection:', error);
        throw error; // Re-throw to let modal handle it
      }
    },
    [operation, refreshOperation]
  );

  /**
   * Handle toggling execution mode between season pack and individual episodes
   */
  const handleToggleMode = useCallback(
    async (groupingKey: string, currentMode: 'season_pack' | 'individual') => {
      if (!operation) return;

      // Toggle mode
      const newMode = currentMode === 'season_pack' ? 'individual' : 'season_pack';

      try {
        await apiClient.updateGroupingMode(operation.id, groupingKey, newMode);
        await refreshOperation();
        showToast(
          `Switched to ${newMode === 'season_pack' ? 'Season Pack' : 'Individual Episodes'} mode`,
          'success',
          3000
        );
      } catch (error) {
        console.error('Failed to toggle grouping mode:', error);
        showToast(
          `Failed to switch to ${newMode === 'season_pack' ? 'Season Pack' : 'Individual Episodes'} mode`,
          'error',
          4000
        );
      }
    },
    [operation, refreshOperation, showToast]
  );

  return {
    handleSelectSeasonPack,
    handleToggleMode
  };
};
