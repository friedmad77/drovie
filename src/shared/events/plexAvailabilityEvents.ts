/**
 * Event system for Plex availability checker notifications
 *
 * This module has been migrated to use the unified EventBus system.
 * Legacy exports are maintained for backward compatibility during migration.
 *
 * @deprecated Use EventBus.emit('plex:availability-changed', ...) and useEventBus hook instead
 */

import { EventBus } from './EventBus';
import { PlexAvailabilityChangedEvent } from './eventTypes';

// Re-export the type for backward compatibility
export type PlexAvailabilityChangeDetail = PlexAvailabilityChangedEvent;

export const PLEX_AVAILABILITY_CHANGED_EVENT = 'plexAvailabilityChanged';

/**
 * Dispatch a Plex availability changed event
 * @deprecated Use EventBus.emit('plex:availability-changed', detail) instead
 */
export function dispatchPlexAvailabilityChanged(detail: PlexAvailabilityChangedEvent): void {
  console.log(
    `🔄 [PlexAvailabilityEvent] Dispatched: ${detail.transitionedToAvailable} movies transitioned to available (checked ${detail.totalChecked} requests)`
  );

  // Use the new EventBus
  EventBus.emit('plex:availability-changed', detail);
}

/**
 * Listen for Plex availability changes
 * @deprecated Use useEventBus('plex:availability-changed', callback) hook in React components
 */
export function onPlexAvailabilityChanged(
  callback: (detail: PlexAvailabilityChangedEvent) => void
): () => void {
  // Use the new EventBus
  return EventBus.on('plex:availability-changed', callback);
}
