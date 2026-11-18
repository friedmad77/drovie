import React, { createContext, useContext, useEffect, useRef, useCallback, useState } from 'react';
import { useAuth } from '../../features/authentication/AuthContext';
import { EventBus } from '../events/EventBus';
import { useUI } from './UIContext';

/**
 * Server-Sent Events Context
 *
 * Provides a SINGLE shared SSE connection for the entire application.
 * Components subscribe to events through this context instead of creating
 * their own connections.
 *
 * This prevents the connection exhaustion issue where each component
 * was creating its own EventSource, leading to 6+ simultaneous connections.
 */

export interface RequestChangedEvent {
  changeType: 'add' | 'update' | 'delete';
  requestId: string;
  /** TMDB id of the affected title. Present on availability broadcasts; used to patch the
   *  movie enrichment cache in place so an already-open tab reflects a Plex flip without a reload. */
  tmdbId?: number;
  previousStatus?: string;
  newStatus?: string;
  title?: string;
  contentType?: 'movie' | 'episode';
  source?: string;
  timestamp: number;
}

export interface TransferProgressEvent {
  requestId: string;
  title: string;
  /** put.io's transfer id; null for Radarr and Sonarr. */
  transferId: number | null;
  /** 'radarr' or 'sonarr' for Arr downloads; absent for put.io. */
  provider?: 'radarr' | 'sonarr';
  status: string;
  progress: number;
  // Post-download "Finishing" phase progress reported by put.io
  // (completion_percent). Null outside the COMPLETING status.
  completionProgress?: number | null;
  speed: number;
  eta: number | null;
  isStalled: boolean;
  stalledSince: number | null;
  timestamp: number;
  // Final-mile stage fields (all optional — older servers and several other
  // emitters omit them; a consumer's fallback for an absent `stage` must
  // keep today's rendering exactly, which is what makes this deployable in
  // either order relative to the backend).
  stage?: 'putio_download' | 'putio_finalize' | 'library_download' | 'library_copy' | 'plex_scan';
  localProgress?: number | null;
  localSpeed?: number | null;
  localEta?: number | null;
  localBytesDone?: number | null;
  localSizeBytes?: number | null;
  processorStale?: boolean;
}

type EventHandler<T = unknown> = (data: T) => void;

interface ServerEventsContextType {
  subscribe: <T = unknown>(eventType: string, handler: EventHandler<T>) => () => void;
  isConnected: boolean;
  getStatus: () => {
    connected: boolean;
    readyState?: number;
    reconnectAttempts: number;
    activeListeners: Array<{ event: string; count: number }>;
  };
}

const ServerEventsContext = createContext<ServerEventsContextType | undefined>(undefined);

export const ServerEventsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const { toast } = useUI();
  const eventSourceRef = useRef<EventSource | null>(null);
  const listenersRef = useRef<Map<string, Set<EventHandler>>>(new Map());
  const reconnectTimeoutRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  // Bumped by every connect and disconnect, so a ticket fetch that finishes
  // after a disconnect does not open a stream nobody wants.
  const connectGenerationRef = useRef(0);
  const isConnectingRef = useRef(false);
  const [isConnected, setIsConnected] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  
  // Use refs to store current values to avoid dependency issues
  const userRef = useRef(user);
  const toastRef = useRef(toast);
  
  // Keep refs in sync with current values
  useEffect(() => {
    userRef.current = user;
    toastRef.current = toast;
  }, [user, toast]);

  /**
   * Subscribe to a specific event type
   */
  const subscribe = useCallback(<T = unknown,>(eventType: string, handler: EventHandler<T>) => {
    if (!listenersRef.current.has(eventType)) {
      listenersRef.current.set(eventType, new Set());
    }
    listenersRef.current.get(eventType)!.add(handler as EventHandler);

    console.log(`[SSE] Subscribed to event: ${eventType} (${listenersRef.current.get(eventType)!.size} listeners)`);

    // Return unsubscribe function
    return () => {
      const handlers = listenersRef.current.get(eventType);
      if (handlers) {
        handlers.delete(handler as EventHandler);
        if (handlers.size === 0) {
          listenersRef.current.delete(eventType);
          console.log(`[SSE] All listeners removed for: ${eventType}`);
        } else {
          console.log(`[SSE] Unsubscribed from: ${eventType} (${handlers.size} remaining)`);
        }
      }
    };
  }, []);

  /**
   * Connect to SSE endpoint
   */
  const connect = useCallback(() => {
    if (!user) {
      console.log('[SSE] No user authenticated, skipping connection');
      return;
    }

    if (isConnectingRef.current) {
      console.log('[SSE] Connection already in progress, skipping');
      return;
    }

    // Close existing connection
    if (eventSourceRef.current) {
      console.log('[SSE] Closing existing connection before reconnecting');
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    isConnectingRef.current = true;
    console.log('[SSE] Connecting to server events...');

    // Get JWT token from localStorage (stored as 'authToken' by the auth system)
    const token = localStorage.getItem('authToken');
    if (!token) {
      console.error('[SSE] No auth token found in localStorage, cannot establish connection');
      isConnectingRef.current = false;
      return;
    }

    const openStream = (url: string) => {
      const eventSource = new EventSource(url, {
        withCredentials: true
      });

      eventSourceRef.current = eventSource;

      // Connection opened (SSE standard 'open' event)
      eventSource.onopen = () => {
        console.log('[SSE] Connection opened');
        isConnectingRef.current = false;
        setIsConnected(true);
      };

      // Connection confirmed by server
      eventSource.addEventListener('connected', (event) => {
        const data = JSON.parse(event.data);
        console.log('[SSE] Connected to server:', data);
        reconnectAttemptsRef.current = 0; // Reset backoff on successful connection
      });

      // Listen for heartbeat events (keep-alive)
      eventSource.addEventListener('heartbeat', (event) => {
        try {
          const data = JSON.parse(event.data);
          console.log('[SSE] Heartbeat received:', data);
        } catch {
          // Heartbeat might not have JSON data, just log it
          console.log('[SSE] Heartbeat received (no data)');
        }
      });

      /**
       * Generic event handler factory
       * Creates a handler that parses JSON, logs the event, and notifies all registered listeners
       */
      const createEventHandler = (eventType: string) => (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data);
          console.log(`[SSE] ${eventType} event received:`, data);

          const handlers = listenersRef.current.get(eventType);
          if (handlers && handlers.size > 0) {
            console.log(`[SSE] Notifying ${handlers.size} listener(s) of ${eventType}`);
            handlers.forEach(handler => {
              try {
                handler(data);
              } catch (error) {
                console.error(`[SSE] Error in ${eventType} handler:`, error);
              }
            });
          } else {
            console.log(`[SSE] No listeners registered for ${eventType}`);
          }
        } catch (error) {
          console.error(`[SSE] Failed to parse ${eventType} event:`, error);
        }
      };

      // Register all event handlers using the factory
      const eventTypes = [
        'request:changed',
        'transfer:progress',
        'transfer:stalled',
        'transfer:resumed',
        'bulk-search:progress',
        'bulk-search:complete',
        'bulk-transfer:progress',
        'bulk-transfer:complete',
        'bulk-transfer:error',
        'nas:scan-start',
        'nas:scan-progress',
        'nas:scan-complete',
        'nas:scan-finished',
        'nas:scan-cancelled',
        'plex:library-new',
        'plex:webhook-event'
      ];

      eventTypes.forEach(eventType => {
        eventSource.addEventListener(eventType, createEventHandler(eventType));
      });

      // Convert plex:library-new SSE event to EventBus plex:availability-changed event
      // This triggers refreshes in UserRequests, RecentlyAddedMovies, RecentlyAddedTVShows
      // Only emit if requests were actually updated (updatedRequestCount > 0)
      eventSource.addEventListener('plex:library-new', (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data);
          console.log('[SSE] plex:library-new event received:', data);
        
          // Only emit EventBus event if requests were actually updated
          const updatedRequestCount = data.updatedRequestCount || 0;
          if (updatedRequestCount > 0) {
            console.log(`[SSE] Emitting EventBus plex:availability-changed for ${updatedRequestCount} updated request(s)`);
            EventBus.emit('plex:availability-changed', {
              transitionedToAvailable: updatedRequestCount,
              totalChecked: updatedRequestCount,
              timestamp: new Date(),
              checkType: 'manual' as const
            });
          } else {
            console.log('[SSE] No requests were updated, skipping plex:availability-changed event');
          }
        } catch (error) {
          console.error('[SSE] Failed to process plex:library-new event:', error);
        }
      });

      // Show toast notification to admins when plex webhook events are received
      eventSource.addEventListener('plex:webhook-event', (event: MessageEvent) => {
        try {
          const data = JSON.parse(event.data);
          console.log('[SSE] plex:webhook-event received:', data);
        
          // Use refs to access current values without causing dependency issues
          const currentUser = userRef.current;
          const currentToast = toastRef.current;
        
          // Only show toast if user is admin
          if (currentUser?.isAdmin && currentToast) {
            const eventTypeLabels: Record<string, string> = {
              'media.scrobble': 'Media Scrobbled',
              'library.new': 'New Content Added',
              'library.on.deck': 'Added to Continue Watching'
            };
          
            const eventLabel = eventTypeLabels[data.event] || data.event;
            const contentType = data.type === 'movie' ? 'Movie' : data.type === 'show' ? 'TV Show' : 'Content';
            const message = `${eventLabel}: ${data.title || 'Unknown'} (${contentType})`;
          
            currentToast.showToast(message, 'info', 5000);
          }
        } catch (error) {
          console.error('[SSE] Failed to process plex:webhook-event:', error);
        }
      });

      // Handle errors and reconnection
      eventSource.onerror = (error) => {
        console.error('[SSE] Connection error:', error);
        isConnectingRef.current = false;
        setIsConnected(false);
        eventSource.close();

        // Exponential backoff: 1s, 2s, 4s, 8s, 16s, max 30s
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 30000);
        reconnectAttemptsRef.current++;

        console.log(`[SSE] Reconnecting in ${delay}ms (attempt ${reconnectAttemptsRef.current})...`);

        reconnectTimeoutRef.current = window.setTimeout(() => {
          connect();
        }, delay);
      };
    };

    // EventSource can't send headers, so trade the login token for a one-time
    // ticket and open the stream with that: the token itself never appears in
    // a URL, and so never in a proxy or access log (PLX-399). If the ticket
    // request fails, the stream is refused and onerror's backoff retries.
    const generation = ++connectGenerationRef.current;
    void (async () => {
      let ticket = '';
      try {
        const response = await fetch('/api/sse/ticket', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (response.ok) ticket = ((await response.json()) as { ticket?: string }).ticket ?? '';
      } catch {
        // Network error: fall through to the refused stream.
      }
      if (generation !== connectGenerationRef.current) return; // disconnected meanwhile
      openStream(`/api/sse/events?ticket=${encodeURIComponent(ticket)}`);
    })();
  }, [user]); // Only depend on user, not toast (using ref instead)

  /**
   * Disconnect from SSE
   */
  const disconnect = useCallback(() => {
    console.log('[SSE] Disconnecting...');
    connectGenerationRef.current++;

    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }

    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    setIsConnected(false);
    isConnectingRef.current = false;
    reconnectAttemptsRef.current = 0;
  }, []);

  /**
   * Get connection status (for debugging)
   */
  const getStatus = useCallback(() => {
    return {
      connected: eventSourceRef.current !== null && eventSourceRef.current.readyState === EventSource.OPEN,
      readyState: eventSourceRef.current?.readyState,
      reconnectAttempts: reconnectAttemptsRef.current,
      activeListeners: Array.from(listenersRef.current.entries()).map(([event, handlers]) => ({
        event,
        count: handlers.size
      }))
    };
  }, []);

  // Track when initial authentication check is complete
  useEffect(() => {
    if (!loading) {
      setAuthReady(true);
      console.log('[SSE Context] Auth check complete, ready for connections');
    }
  }, [loading]);

  // Connect when user is authenticated, disconnect when not
  useEffect(() => {
    // Wait for initial auth check to complete before attempting connection
    if (!authReady) {
      console.log('[SSE Context] Waiting for auth check to complete...');
      return;
    }

    if (user) {
      // Only connect if not already connected (prevents duplicate connections)
      if (!eventSourceRef.current || eventSourceRef.current.readyState !== EventSource.OPEN) {
        console.log('[SSE Context] User authenticated, establishing connection');
        connect();
      } else {
        console.log('[SSE Context] User object changed but connection already active, skipping reconnect');
      }
    } else {
      console.log('[SSE Context] User not authenticated, disconnecting');
      disconnect();
    }

    return () => {
      // Only disconnect in cleanup if user is becoming null (logout scenario)
      // Don't disconnect when user object reference just changes
      if (!user) {
        disconnect();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, authReady]); // Track user ID and auth readiness

  // Memoize context value to prevent unnecessary re-renders of consumer components
  const contextValue = React.useMemo(() => ({
    subscribe,
    isConnected,
    getStatus
  }), [subscribe, isConnected, getStatus]);

  return (
    <ServerEventsContext.Provider value={contextValue}>
      {children}
    </ServerEventsContext.Provider>
  );
};

/**
 * Hook to access the shared SSE connection
 *
 * Usage in components:
 *   const { subscribe } = useServerEvents();
 *
 *   useEffect(() => {
 *     const unsubscribe = subscribe('request:changed', (data) => {
 *       console.log('Event received:', data);
 *       refreshData();
 *     });
 *     return unsubscribe;
 *   }, [subscribe]);
 */
export const useServerEvents = () => {
  const context = useContext(ServerEventsContext);
  if (context === undefined) {
    throw new Error('useServerEvents must be used within a ServerEventsProvider');
  }
  return context;
};

/**
 * Non-throwing variant. Returns the context, or `undefined` when no
 * ServerEventsProvider is mounted. Use this for optional, non-critical
 * consumers (e.g. a cache that patches itself from SSE) that should degrade
 * gracefully rather than crash the tree when the provider is absent.
 */
export const useOptionalServerEvents = () => useContext(ServerEventsContext);
