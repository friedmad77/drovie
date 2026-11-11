/**
 * Unified EventBus for application-wide event management
 *
 * This module provides a type-safe, centralized event system that consolidates
 * all event patterns previously scattered across the codebase. It supports:
 * - Type-safe event subscriptions with autocomplete
 * - Automatic cleanup with unsubscribe functions
 * - Error handling and logging
 * - Event history for debugging
 * - Optional cross-tab communication via localStorage
 */

import { EventName, EventPayload } from './eventTypes';

/**
 * Listener function type - accepts event payload and returns void
 */
type EventListener<T extends EventName> = (payload: EventPayload<T>) => void;

/**
 * Unsubscribe function returned from event subscriptions
 */
type UnsubscribeFunction = () => void;

/**
 * Event history entry for debugging
 */
interface EventHistoryEntry {
  eventName: string;
  payload: unknown;
  timestamp: number;
}

/**
 * Configuration options for the EventBus
 */
interface EventBusConfig {
  /** Enable debug logging to console */
  debug?: boolean;
  /** Maximum number of events to keep in history */
  historySize?: number;
  /** Enable cross-tab communication via localStorage */
  enableCrossTab?: boolean;
  /** localStorage key for cross-tab events */
  crossTabKey?: string;
}

/**
 * Unified EventBus class - singleton pattern
 */
class EventBusImpl {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private listeners: Map<EventName, Set<EventListener<any>>> = new Map();
  private history: EventHistoryEntry[] = [];
  private config: Required<EventBusConfig>;

  constructor(config: EventBusConfig = {}) {
    this.config = {
      debug: config.debug ?? false,
      historySize: config.historySize ?? 50,
      enableCrossTab: config.enableCrossTab ?? false,
      crossTabKey: config.crossTabKey ?? 'eventbus-cross-tab',
    };

    // Set up cross-tab communication if enabled
    if (this.config.enableCrossTab && typeof window !== 'undefined') {
      this.setupCrossTabCommunication();
    }
  }

  /**
   * Subscribe to an event
   * @param eventName - The event to listen for
   * @param listener - Callback function to execute when event fires
   * @returns Unsubscribe function to remove the listener
   */
  public on<T extends EventName>(
    eventName: T,
    listener: EventListener<T>
  ): UnsubscribeFunction {
    // Get or create listener set for this event
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set());
    }

    const listenerSet = this.listeners.get(eventName)!;
    listenerSet.add(listener);

    if (this.config.debug) {
      console.log(`[EventBus] Subscribed to '${eventName}' (${listenerSet.size} listeners)`);
    }

    // Return unsubscribe function
    return () => {
      listenerSet.delete(listener);
      if (this.config.debug) {
        console.log(`[EventBus] Unsubscribed from '${eventName}' (${listenerSet.size} listeners)`);
      }

      // Clean up empty sets
      if (listenerSet.size === 0) {
        this.listeners.delete(eventName);
      }
    };
  }

  /**
   * Emit an event to all subscribers
   * @param eventName - The event to emit
   * @param payload - The event payload
   */
  public emit<T extends EventName>(eventName: T, payload: EventPayload<T>): void {
    const listenerSet = this.listeners.get(eventName);

    if (this.config.debug) {
      console.log(
        `[EventBus] Emitting '${eventName}' to ${listenerSet?.size ?? 0} listeners`,
        payload
      );
    }

    // Add to history
    this.addToHistory(eventName, payload);

    // Broadcast to other tabs if cross-tab is enabled (MUST happen before early return)
    if (this.config.enableCrossTab && typeof window !== 'undefined') {
      this.broadcastToOtherTabs(eventName, payload);
    }

    // No listeners registered for this event
    if (!listenerSet || listenerSet.size === 0) {
      return;
    }

    // Call all listeners with error handling
    listenerSet.forEach((listener) => {
      try {
        listener(payload);
      } catch (error) {
        console.error(`[EventBus] Error in listener for '${eventName}':`, error);
      }
    });
  }

  /**
   * Subscribe to an event for a single occurrence (auto-unsubscribe after first event)
   * @param eventName - The event to listen for
   * @param listener - Callback function to execute when event fires
   * @returns Unsubscribe function (in case you want to cancel before event fires)
   */
  public once<T extends EventName>(
    eventName: T,
    listener: EventListener<T>
  ): UnsubscribeFunction {
    const wrappedListener: EventListener<T> = (payload) => {
      unsubscribe();
      listener(payload);
    };

    const unsubscribe = this.on(eventName, wrappedListener);
    return unsubscribe;
  }

  /**
   * Remove all listeners for a specific event, or all listeners if no event specified
   * @param eventName - Optional event name to clear (clears all if not specified)
   */
  public clear(eventName?: EventName): void {
    if (eventName) {
      this.listeners.delete(eventName);
      if (this.config.debug) {
        console.log(`[EventBus] Cleared all listeners for '${eventName}'`);
      }
    } else {
      this.listeners.clear();
      if (this.config.debug) {
        console.log('[EventBus] Cleared all listeners');
      }
    }
  }

  /**
   * Get the number of listeners for a specific event
   * @param eventName - The event to check
   * @returns Number of listeners
   */
  public listenerCount(eventName: EventName): number {
    return this.listeners.get(eventName)?.size ?? 0;
  }

  /**
   * Get the event history (for debugging)
   * @returns Array of recent event entries
   */
  public getHistory(): ReadonlyArray<EventHistoryEntry> {
    return [...this.history];
  }

  /**
   * Clear the event history
   */
  public clearHistory(): void {
    this.history = [];
    if (this.config.debug) {
      console.log('[EventBus] Cleared event history');
    }
  }

  /**
   * Enable or disable debug logging
   * @param enabled - Whether to enable debug logging
   */
  public setDebug(enabled: boolean): void {
    this.config.debug = enabled;
  }

  // ============================================================================
  // Private Helper Methods
  // ============================================================================

  /**
   * Add an event to the history buffer
   */
  private addToHistory(eventName: string, payload: unknown): void {
    this.history.push({
      eventName,
      payload,
      timestamp: Date.now(),
    });

    // Trim history to max size (FIFO)
    if (this.history.length > this.config.historySize) {
      this.history.shift();
    }
  }

  /**
   * Set up localStorage listener for cross-tab communication
   */
  private setupCrossTabCommunication(): void {
    window.addEventListener('storage', (event) => {
      if (event.key === this.config.crossTabKey && event.newValue) {
        try {
          const { eventName, payload } = JSON.parse(event.newValue);

          if (this.config.debug) {
            console.log(`[EventBus] Received cross-tab event '${eventName}'`, payload);
          }

          // Emit the event locally (but don't re-broadcast to avoid loops)
          const listenerSet = this.listeners.get(eventName);
          if (listenerSet) {
            listenerSet.forEach((listener) => {
              try {
                listener(payload);
              } catch (error) {
                console.error(`[EventBus] Error in cross-tab listener for '${eventName}':`, error);
              }
            });
          }
        } catch (error) {
          console.error('[EventBus] Error parsing cross-tab event:', error);
        }
      }
    });
  }

  /**
   * Broadcast an event to other tabs via localStorage
   */
  private broadcastToOtherTabs(eventName: string, payload: unknown): void {
    try {
      const message = JSON.stringify({ eventName, payload });
      localStorage.setItem(this.config.crossTabKey, message);

      // Remove immediately to allow future events (localStorage only fires if value changes)
      setTimeout(() => {
        try {
          localStorage.removeItem(this.config.crossTabKey);
        } catch {
          // Ignore cleanup errors
        }
      }, 100);
    } catch (error) {
      console.error('[EventBus] Error broadcasting cross-tab event:', error);
    }
  }
}

// ============================================================================
// Singleton Export
// ============================================================================

/**
 * Global EventBus instance - debug logging disabled by default
 * Enable manually via: window.__EVENTBUS_DEBUG__.setDebug(true)
 */
export const EventBus = new EventBusImpl({
  debug: false, // Disabled by default - enable via window.__EVENTBUS_DEBUG__.setDebug(true)
  historySize: 50,
  enableCrossTab: true,
  crossTabKey: 'plex-request-eventbus',
});

// Export the class for testing purposes
export { EventBusImpl };
