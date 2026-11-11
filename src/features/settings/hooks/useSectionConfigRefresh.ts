/**
 * Section configuration refresh hook
 *
 * This hook has been migrated to use the unified EventBus system.
 * The API remains the same for backward compatibility.
 *
 * @deprecated Use useEventBus('section:config-refresh', callback) and EventBus.emit() directly
 */

import { useCallback } from 'react';
import { EventBus } from '../../../shared/events/EventBus';

export const useSectionConfigRefresh = () => {
  const triggerRefresh = useCallback(() => {
    // Emit event with timestamp
    EventBus.emit('section:config-refresh', {
      timestamp: Date.now()
    });
  }, []);

  const subscribeToRefresh = useCallback((callback: () => void) => {
    // Subscribe via EventBus and convert payload to simple callback
    return EventBus.on('section:config-refresh', () => {
      callback();
    });
  }, []);

  return {
    triggerRefresh,
    subscribeToRefresh
  };
};