/**
 * EventBus Debugging Utilities
 *
 * This module provides developer tools for monitoring and debugging EventBus activity.
 * Available in development mode via browser console.
 */

import { EventBus } from './EventBus';
import { EventName } from './eventTypes';

/**
 * Global EventBus debug interface exposed to window object
 * Access via: window.__EVENTBUS_DEBUG__
 */
interface EventBusDebugAPI {
  /** Enable/disable debug logging */
  setDebug: (enabled: boolean) => void;
  /** Get event history */
  getHistory: () => ReadonlyArray<unknown>;
  /** Clear event history */
  clearHistory: () => void;
  /** Get listener count for an event */
  listenerCount: (eventName: EventName) => number;
  /** Clear all listeners */
  clearAll: () => void;
  /** Clear listeners for specific event */
  clear: (eventName: EventName) => void;
  /** Print formatted event history to console */
  printHistory: () => void;
  /** Monitor a specific event (logs all occurrences) */
  monitor: (eventName: EventName) => () => void;
  /** Get info about all registered events */
  getInfo: () => void;
}

/**
 * Format and print event history to console
 */
function printHistory() {
  const history = EventBus.getHistory();

  if (history.length === 0) {
    console.log('📭 Event history is empty');
    return;
  }

  console.group(`📊 EventBus History (${history.length} events)`);

  history.forEach((entry, index) => {
    const date = new Date(entry.timestamp);
    const timeStr = date.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }) + '.' + date.getMilliseconds().toString().padStart(3, '0');

    console.groupCollapsed(
      `%c${index + 1}. %c${entry.eventName} %c@ ${timeStr}`,
      'color: #666',
      'color: #ff9500; font-weight: bold',
      'color: #666; font-size: 0.9em'
    );
    console.log('Payload:', entry.payload);
    console.groupEnd();
  });

  console.groupEnd();
}

/**
 * Monitor a specific event and log all occurrences
 */
function monitor(eventName: EventName): () => void {
  console.log(`🔍 Monitoring event: "${eventName}"`);
  console.log('Call the returned function to stop monitoring');

  const unsubscribe = EventBus.on(eventName, (payload) => {
    const now = new Date();
    const timestamp = now.toLocaleTimeString('en-US', {
      hour12: false
    }) + '.' + now.getMilliseconds().toString().padStart(3, '0');

    console.group(`🔔 Event: %c${eventName} %c@ ${timestamp}`, 'color: #ff9500; font-weight: bold', 'color: #666');
    console.log('Payload:', payload);
    console.trace('Stack trace:');
    console.groupEnd();
  });

  return () => {
    unsubscribe();
    console.log(`✋ Stopped monitoring: "${eventName}"`);
  };
}

/**
 * Get info about all registered events and listeners
 */
function getInfo() {
  const eventTypes: EventName[] = [
    'plex:availability-changed',
    'cache:recently-added-updated',
    'section:config-refresh',
    'request:changed',
    'request:movie-availability-update'
  ];

  console.group('📡 EventBus Info');

  console.log('Total event history:', EventBus.getHistory().length);
  console.log('\nRegistered Events:');

  eventTypes.forEach(eventName => {
    const count = EventBus.listenerCount(eventName);
    const icon = count > 0 ? '🟢' : '⚪';
    console.log(`${icon} ${eventName}: ${count} listener(s)`);
  });

  console.groupEnd();
}

/**
 * Initialize debug API and expose to window object
 */
export function initEventBusDebug(): void {
  // Only expose in development mode
  if (import.meta.env.DEV) {
    const debugAPI: EventBusDebugAPI = {
      setDebug: EventBus.setDebug.bind(EventBus),
      getHistory: EventBus.getHistory.bind(EventBus),
      clearHistory: EventBus.clearHistory.bind(EventBus),
      listenerCount: EventBus.listenerCount.bind(EventBus),
      clearAll: () => EventBus.clear(),
      clear: EventBus.clear.bind(EventBus),
      printHistory,
      monitor,
      getInfo
    };

    // Expose to window
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__EVENTBUS_DEBUG__ = debugAPI;

    // Print welcome message
    console.log(
      '%c🔧 EventBus Debug Tools Available',
      'color: #ff9500; font-size: 14px; font-weight: bold'
    );
    console.log(
      'Access via: %cwindow.__EVENTBUS_DEBUG__',
      'color: #0099ff; font-family: monospace'
    );
    console.log('\nAvailable methods:');
    console.log('  - setDebug(enabled)       Enable/disable debug logging');
    console.log('  - getHistory()            Get event history array');
    console.log('  - printHistory()          Print formatted history');
    console.log('  - clearHistory()          Clear event history');
    console.log('  - monitor(eventName)      Monitor specific event');
    console.log('  - getInfo()               Show all events and listener counts');
    console.log('  - listenerCount(event)    Get listener count');
    console.log('  - clear(eventName)        Clear listeners for event');
    console.log('  - clearAll()              Clear all listeners');
    console.log('\nExample: __EVENTBUS_DEBUG__.printHistory()');
  }
}

// Auto-initialize in development
if (import.meta.env.DEV && typeof window !== 'undefined') {
  initEventBusDebug();
}
