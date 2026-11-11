/**
 * Cache busting utilities for coordinating between frontend and backend
 *
 * This module has been migrated to use the unified EventBus system.
 * Legacy exports are maintained for backward compatibility during migration.
 *
 * @deprecated Use EventBus.emit('cache:recently-added-updated', ...) instead
 */

import { EventBus } from '../events/EventBus';
import { CacheBustEvent as CacheBustEventType } from '../events/eventTypes';

// Legacy type for backward compatibility
export interface CacheBustEvent {
  type: 'RECENTLY_ADDED_PLEX_UPDATED';
  timestamp: number;
  payload?: {
    newMovieCount: number;
    affectedRequestIds: number[];
  };
}

// Legacy listener type
type CacheBustListener = (event: CacheBustEvent) => void;

/**
 * @deprecated Use useEventBus('cache:recently-added-updated', callback) instead
 */
export const addCacheBustListener = (listener: CacheBustListener) => {
  // Convert legacy format to new format
  const wrappedListener = (event: CacheBustEventType) => {
    const legacyEvent: CacheBustEvent = {
      type: 'RECENTLY_ADDED_PLEX_UPDATED',
      timestamp: event.timestamp,
      payload: event.payload
    };
    listener(legacyEvent);
  };

  return EventBus.on('cache:recently-added-updated', wrappedListener);
};

/**
 * @deprecated Use EventBus.emit('cache:recently-added-updated', ...) instead
 */
export const broadcastCacheBustEvent = (event: CacheBustEvent) => {
  console.log('[CacheBusting] Broadcasting cache bust event:', event.type);

  // Convert legacy format to new format
  const newEvent: CacheBustEventType = {
    timestamp: event.timestamp,
    payload: event.payload
  };

  EventBus.emit('cache:recently-added-updated', newEvent);
};

/**
 * @deprecated Use EventBus.emit('cache:recently-added-updated', ...) instead
 */
export const triggerCacheBustFromAPI = async (event: CacheBustEvent) => {
  try {
    console.log('[CacheBusting] Triggering cache bust from API');

    // Convert legacy format to new format
    const newEvent: CacheBustEventType = {
      timestamp: event.timestamp,
      payload: event.payload
    };

    // EventBus now handles cross-tab communication automatically
    EventBus.emit('cache:recently-added-updated', newEvent);
  } catch (error) {
    console.error('[CacheBusting] Error triggering cache bust from API:', error);
  }
};

// Integration with request status changes
export const handleRequestStatusChange = (requestId: number, oldStatus: string, newStatus: string) => {
  // Only bust cache if a movie became available (i.e., was added to Plex)
  if ((oldStatus === 'pending' || oldStatus === 'wanted') && newStatus === 'available') {
    triggerCacheBustFromAPI({
      type: 'RECENTLY_ADDED_PLEX_UPDATED',
      timestamp: Date.now(),
      payload: {
        newMovieCount: 1,
        affectedRequestIds: [requestId]
      }
    });
  }
};