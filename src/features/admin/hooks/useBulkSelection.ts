import { useState, useCallback } from 'react';
import type { BulkOperation } from '../../../shared/utils/apiTypes';

/**
 * Custom hook for managing bulk operation selection state
 *
 * Handles:
 * - Individual request inclusion/exclusion checkboxes
 * - TV show grouping (season pack) inclusion/exclusion
 * - Toggle all functionality
 * - Selection state persistence
 */
export const useBulkSelection = (operation: BulkOperation | null) => {
  const [excludedRequests, setExcludedRequests] = useState<Set<number>>(new Set());
  const [excludedGroupings, setExcludedGroupings] = useState<Set<string>>(new Set());

  /**
   * Toggle inclusion/exclusion of an individual request
   */
  const toggleRequestExclusion = useCallback((requestId: number) => {
    setExcludedRequests((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(requestId)) {
        newSet.delete(requestId);
      } else {
        newSet.add(requestId);
      }
      return newSet;
    });
  }, []);

  /**
   * Toggle inclusion/exclusion of a TV show grouping (season pack)
   */
  const toggleGroupingExclusion = useCallback((groupingKey: string) => {
    setExcludedGroupings((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(groupingKey)) {
        newSet.delete(groupingKey);
      } else {
        newSet.add(groupingKey);
      }
      return newSet;
    });
  }, []);

  /**
   * Toggle all eligible requests (select all / deselect all)
   *
   * Eligible requests are those that:
   * - Have found torrents (selected_torrent exists)
   * - Are not covered by a season pack selection
   */
  const toggleAllRequests = useCallback(() => {
    if (!operation) return;

    // Get all request IDs that have found torrents and are not covered by season packs
    const eligibleRequestIds: number[] = [];

    Object.entries(operation.results).forEach(([requestKey, result]) => {
      if (!requestKey.startsWith('request_')) return;

      const r = result as {
        selected_torrent?: unknown;
        request_info?: { type: string };
      };

      const requestId = parseInt(requestKey.replace('request_', ''));
      const isCoveredBySeasonPack = r.request_info?.type === 'episode' && operation.tvGroupings &&
        Object.values(operation.tvGroupings).some(grouping => {
          const selectedMode = grouping.selectedMode || grouping.searchMode;
          return selectedMode === 'season_pack' && grouping.episodes.some(ep => ep.id === requestId);
        });

      if (r.selected_torrent && !isCoveredBySeasonPack) {
        eligibleRequestIds.push(requestId);
      }
    });

    // If all eligible requests are included (none excluded), exclude all
    // Otherwise, include all (clear exclusions)
    if (excludedRequests.size === 0) {
      setExcludedRequests(new Set(eligibleRequestIds));
    } else {
      setExcludedRequests(new Set());
    }
  }, [operation, excludedRequests.size]);

  /**
   * Clear all exclusions (include everything)
   */
  const clearExclusions = useCallback(() => {
    setExcludedRequests(new Set());
    setExcludedGroupings(new Set());
  }, []);

  /**
   * Check if a request is excluded from transfer
   */
  const isRequestExcluded = useCallback((requestId: number) => {
    return excludedRequests.has(requestId);
  }, [excludedRequests]);

  /**
   * Check if a grouping is excluded from transfer
   */
  const isGroupingExcluded = useCallback((groupingKey: string) => {
    return excludedGroupings.has(groupingKey);
  }, [excludedGroupings]);

  /**
   * Get count of excluded requests
   */
  const getExcludedRequestsCount = useCallback(() => {
    return excludedRequests.size;
  }, [excludedRequests.size]);

  /**
   * Get count of excluded groupings
   */
  const getExcludedGroupingsCount = useCallback(() => {
    return excludedGroupings.size;
  }, [excludedGroupings.size]);

  return {
    // State
    excludedRequests,
    excludedGroupings,

    // Actions
    toggleRequestExclusion,
    toggleGroupingExclusion,
    toggleAllRequests,
    clearExclusions,

    // Helpers
    isRequestExcluded,
    isGroupingExcluded,
    getExcludedRequestsCount,
    getExcludedGroupingsCount,
  };
};
