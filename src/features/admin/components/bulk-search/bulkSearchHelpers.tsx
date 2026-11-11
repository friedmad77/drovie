import React from 'react';

/**
 * Utility functions for bulk torrent search operations
 *
 * Extracted from BulkTorrentSearch component as part of PLX-176 refactoring
 */

/**
 * Format bytes to human-readable string (B, KB, MB, GB, TB)
 */
export const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

/**
 * Get status badge color class based on operation status
 */
export const getStatusColor = (status: string): string => {
  const colors: Record<string, string> = {
    initializing: 'bg-blue-500',
    searching: 'bg-yellow-500',
    review: 'bg-purple-500',
    executing: 'bg-orange-500',
    transferring: 'bg-orange-500',
    completed: 'bg-green-500',
    failed: 'bg-red-500',
    cancelled: 'bg-gray-500'
  };

  return colors[status] || 'bg-gray-500';
};

/**
 * Render status badge component
 */
export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  return (
    <span className={`px-3 py-1 rounded-full text-white text-sm ${getStatusColor(status)}`}>
      {status.toUpperCase()}
    </span>
  );
};
