import { useState, useCallback } from 'react';
import type { DetailedSearchLogs } from '../../../shared/utils/apiTypes';

/**
 * Custom hook for managing modal state in bulk torrent search
 *
 * Handles:
 * - Torrent selector modal (for individual requests)
 * - Season pack selection modal (for TV show groupings)
 * - Detailed log modal (for viewing filtering/scoring details)
 * - Modal open/close state management
 */
export const useModalState = () => {
  // Torrent selector modal state
  const [openSelectorRequestId, setOpenSelectorRequestId] = useState<number | null>(null);

  // Season pack selector modal state
  const [seasonPackModalOpen, setSeasonPackModalOpen] = useState(false);
  const [selectedGroupingKey, setSelectedGroupingKey] = useState<string | null>(null);

  // Detailed log modal state
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [selectedRequestLogs, setSelectedRequestLogs] = useState<{
    requestId: number;
    title: string;
    logs: DetailedSearchLogs | null;
  } | null>(null);

  /**
   * Open torrent selector modal for a specific request
   */
  const openTorrentSelector = useCallback((requestId: number) => {
    setOpenSelectorRequestId(requestId);
  }, []);

  /**
   * Close torrent selector modal
   */
  const closeTorrentSelector = useCallback(() => {
    setOpenSelectorRequestId(null);
  }, []);

  /**
   * Open season pack selection modal for a TV show grouping
   */
  const openSeasonPackModal = useCallback((groupingKey: string) => {
    setSelectedGroupingKey(groupingKey);
    setSeasonPackModalOpen(true);
  }, []);

  /**
   * Close season pack selection modal
   */
  const closeSeasonPackModal = useCallback(() => {
    setSeasonPackModalOpen(false);
    setSelectedGroupingKey(null);
  }, []);

  /**
   * Open detailed log modal for a specific request
   */
  const openLogModal = useCallback((requestId: number, title: string, logs: DetailedSearchLogs | null) => {
    setSelectedRequestLogs({ requestId, title, logs });
    setLogModalOpen(true);
  }, []);

  /**
   * Close detailed log modal
   */
  const closeLogModal = useCallback(() => {
    setLogModalOpen(false);
    setSelectedRequestLogs(null);
  }, []);

  /**
   * Close all modals
   */
  const closeAllModals = useCallback(() => {
    setOpenSelectorRequestId(null);
    setSeasonPackModalOpen(false);
    setSelectedGroupingKey(null);
    setLogModalOpen(false);
    setSelectedRequestLogs(null);
  }, []);

  return {
    // Torrent selector modal state
    openSelectorRequestId,
    isTorrentSelectorOpen: openSelectorRequestId !== null,

    // Season pack modal state
    seasonPackModalOpen,
    selectedGroupingKey,

    // Log modal state
    logModalOpen,
    selectedRequestLogs,

    // Torrent selector modal actions
    openTorrentSelector,
    closeTorrentSelector,

    // Season pack modal actions
    openSeasonPackModal,
    closeSeasonPackModal,

    // Log modal actions
    openLogModal,
    closeLogModal,

    // Global actions
    closeAllModals,
  };
};
