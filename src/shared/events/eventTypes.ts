/**
 * Central event type definitions for the unified EventBus system
 *
 * This file contains all event types and their payload interfaces used throughout
 * the application for cross-component communication.
 */

// ============================================================================
// Plex Availability Events
// ============================================================================

export interface PlexAvailabilityChangedEvent {
  /** Number of requests that transitioned to 'available' status */
  transitionedToAvailable: number;
  /** Number of requests that were checked */
  totalChecked: number;
  /** Timestamp when the check completed */
  timestamp: Date;
  /** Type of check that was performed */
  checkType: 'scheduled' | 'manual' | 'startup';
}

// ============================================================================
// Cache Busting Events
// ============================================================================

export interface CacheBustEvent {
  /** Timestamp when the cache bust occurred */
  timestamp: number;
  /** Optional payload with details about what changed */
  payload?: {
    newMovieCount: number;
    affectedRequestIds: number[];
  };
}

// ============================================================================
// Section Configuration Events
// ============================================================================

export interface SectionConfigRefreshEvent {
  /** Timestamp when the config changed */
  timestamp: number;
  /** Optional details about what changed */
  payload?: {
    sectionId?: string;
    action?: 'enable' | 'disable' | 'reorder';
  };
}

// ============================================================================
// User Request Events
// ============================================================================

export interface UserRequestsChangedEvent {
  /** Type of change that occurred */
  changeType: 'add' | 'update' | 'delete';
  /** Request ID affected (if applicable) */
  requestId?: string;
  /** Timestamp of the change */
  timestamp: number;
}

export interface MovieAvailabilityUpdateEvent {
  /** TMDB movie ID */
  movieId: number;
  /** Whether the movie is available on Plex */
  isAvailable: boolean;
  /** Timestamp of the update */
  timestamp: number;
}

// ============================================================================
// Central Event Map
// ============================================================================

/**
 * Master event type map that defines all events in the application.
 * This provides type safety and autocomplete for all event subscriptions.
 */
export interface EventMap {
  // Plex availability
  'plex:availability-changed': PlexAvailabilityChangedEvent;

  // Cache management
  'cache:recently-added-updated': CacheBustEvent;

  // Section configuration
  'section:config-refresh': SectionConfigRefreshEvent;

  // User requests
  'request:changed': UserRequestsChangedEvent;
  'request:movie-availability-update': MovieAvailabilityUpdateEvent;
}

/**
 * Type-safe event names (for autocomplete)
 */
export type EventName = keyof EventMap;

/**
 * Get the payload type for a specific event name
 */
export type EventPayload<T extends EventName> = EventMap[T];
