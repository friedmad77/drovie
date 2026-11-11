import { useState, useCallback } from 'react';

/**
 * Available sort fields for individual results table
 */
export type IndividualResultSortField = 'title' | 'status' | 'quality' | 'size' | 'seeders' | 'score' | 'torrents';

/**
 * Sort direction
 */
export type SortDirection = 'asc' | 'desc';

/**
 * Custom hook for managing table state
 *
 * Handles:
 * - Sortable column state (field + direction)
 * - Expanded row state for showing detailed logs
 * - Row expansion toggle logic
 */
export const useTableState = () => {
  const [sortField, setSortField] = useState<IndividualResultSortField>('status');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  /**
   * Handle sort field change
   * If clicking same field, toggle direction
   * If clicking different field, sort ascending
   */
  const handleSort = useCallback((field: IndividualResultSortField) => {
    if (sortField === field) {
      // Toggle direction
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      // New field, default to ascending
      setSortField(field);
      setSortDirection('asc');
    }
  }, [sortField]);

  /**
   * Toggle expansion of a table row (show/hide detailed logs)
   */
  const handleToggleRow = useCallback((requestId: number) => {
    setExpandedRows((prev) => {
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
   * Check if a row is currently expanded
   */
  const isRowExpanded = useCallback((requestId: number) => {
    return expandedRows.has(requestId);
  }, [expandedRows]);

  /**
   * Expand a specific row
   */
  const expandRow = useCallback((requestId: number) => {
    setExpandedRows((prev) => {
      const newSet = new Set(prev);
      newSet.add(requestId);
      return newSet;
    });
  }, []);

  /**
   * Collapse a specific row
   */
  const collapseRow = useCallback((requestId: number) => {
    setExpandedRows((prev) => {
      const newSet = new Set(prev);
      newSet.delete(requestId);
      return newSet;
    });
  }, []);

  /**
   * Collapse all rows
   */
  const collapseAllRows = useCallback(() => {
    setExpandedRows(new Set());
  }, []);

  /**
   * Expand all rows (useful for debugging or bulk operations)
   */
  const expandAllRows = useCallback((requestIds: number[]) => {
    setExpandedRows(new Set(requestIds));
  }, []);

  return {
    // Sort state
    sortField,
    sortDirection,

    // Expanded rows state
    expandedRows,

    // Sort actions
    handleSort,
    setSortField,
    setSortDirection,

    // Row expansion actions
    handleToggleRow,
    isRowExpanded,
    expandRow,
    collapseRow,
    collapseAllRows,
    expandAllRows,
  };
};
