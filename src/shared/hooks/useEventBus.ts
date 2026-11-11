/**
 * React hook for subscribing to EventBus events
 *
 * This hook provides a React-friendly way to subscribe to EventBus events with:
 * - Automatic cleanup on component unmount
 * - Stable callback references to prevent unnecessary re-subscriptions
 * - Optional conditional subscription (enabled flag)
 */

import { useEffect, useRef } from 'react';
import { EventBus } from '../events/EventBus';
import { EventName, EventPayload } from '../events/eventTypes';

/**
 * Subscribe to an EventBus event in a React component
 *
 * @param eventName - The event to listen for
 * @param callback - Callback function to execute when event fires
 * @param enabled - Whether the subscription is active (default: true)
 *
 * @example
 * ```tsx
 * // Basic usage
 * useEventBus('plex:availability-changed', (detail) => {
 *   console.log(`${detail.transitionedToAvailable} movies became available`);
 *   refetchData();
 * });
 *
 * // Conditional subscription
 * useEventBus('request:changed', handleRequestChange, isAdmin);
 * ```
 */
export function useEventBus<T extends EventName>(
  eventName: T,
  callback: (payload: EventPayload<T>) => void,
  enabled: boolean = true
): void {
  // Use ref to store callback - prevents recreating subscription when callback changes
  const callbackRef = useRef(callback);

  // Keep the ref up to date with the latest callback
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    // Don't subscribe if disabled
    if (!enabled) {
      return;
    }

    // Subscribe with stable callback that uses the ref
    const unsubscribe = EventBus.on(eventName, (payload) => {
      callbackRef.current(payload);
    });

    // Cleanup: unsubscribe when component unmounts or when enabled/eventName changes
    return unsubscribe;
  }, [eventName, enabled]); // Only re-subscribe if event name or enabled flag changes
}

/**
 * Subscribe to an EventBus event for a single occurrence
 * Automatically unsubscribes after the first event is received
 *
 * @param eventName - The event to listen for
 * @param callback - Callback function to execute when event fires
 * @param enabled - Whether the subscription is active (default: true)
 *
 * @example
 * ```tsx
 * useEventBusOnce('cache:recently-added-updated', () => {
 *   console.log('Cache was updated, refreshing once...');
 *   refetchData();
 * });
 * ```
 */
export function useEventBusOnce<T extends EventName>(
  eventName: T,
  callback: (payload: EventPayload<T>) => void,
  enabled: boolean = true
): void {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const unsubscribe = EventBus.once(eventName, (payload) => {
      callbackRef.current(payload);
    });

    return unsubscribe;
  }, [eventName, enabled]);
}

/**
 * Hook to emit events from a React component
 * Returns a stable emit function that won't cause re-renders
 *
 * @returns Emit function for publishing events
 *
 * @example
 * ```tsx
 * function AdminPanel() {
 *   const emit = useEventBusEmit();
 *
 *   const handleSectionReorder = () => {
 *     // Do work...
 *     emit('section:config-refresh', {
 *       timestamp: Date.now(),
 *       payload: { action: 'reorder' }
 *     });
 *   };
 *
 *   return <button onClick={handleSectionReorder}>Reorder</button>;
 * }
 * ```
 */
export function useEventBusEmit() {
  return useRef(EventBus.emit.bind(EventBus)).current;
}
