/**
 * React hook to listen for Plex availability changes
 *
 * This hook has been migrated to use the unified EventBus system.
 * The API remains the same for backward compatibility.
 *
 * @param onAvailabilityChanged - Callback function to execute when availability changes
 * @param enabled - Whether the listener is enabled (default: true)
 *
 * @example
 * ```tsx
 * usePlexAvailabilityEvents(() => {
 *   console.log('Plex availability changed, refreshing data...');
 *   fetchRequests();
 * });
 * ```
 */

import { useEventBus } from './useEventBus';
import { PlexAvailabilityChangedEvent } from '../events/eventTypes';

// Re-export the type for backward compatibility
export type PlexAvailabilityChangeDetail = PlexAvailabilityChangedEvent;

export function usePlexAvailabilityEvents(
  onAvailabilityChanged: (detail: PlexAvailabilityChangedEvent) => void,
  enabled: boolean = true
): void {
  // Delegate to the unified EventBus hook
  useEventBus('plex:availability-changed', onAvailabilityChanged, enabled);
}
