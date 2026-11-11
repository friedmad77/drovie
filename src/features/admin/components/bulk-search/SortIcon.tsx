import React from 'react';
import type { IndividualResultSortField, SortDirection } from '../../hooks';

/**
 * Sort indicator icon component
 *
 * Shows current sort state for a table column:
 * - ⇅ (gray) when column is not sorted
 * - ↑ (blue) when column is sorted ascending
 * - ↓ (blue) when column is sorted descending
 */
export const SortIcon: React.FC<{
  field: string;
  sortField: IndividualResultSortField;
  sortDirection: SortDirection;
}> = ({ field, sortField, sortDirection }) => {
  if (sortField !== field) {
    return <span className="text-gray-600 ml-1">⇅</span>;
  }
  return sortDirection === 'asc' ?
    <span className="text-blue-400 ml-1">↑</span> :
    <span className="text-blue-400 ml-1">↓</span>;
};
