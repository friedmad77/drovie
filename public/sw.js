// Service Worker for Plex Request App Push Notifications
// This service worker handles push notifications and dynamic caching

// Build hash is injected during Docker build - ensures unique cache per deployment
const CACHE_VERSION = '__BUILD_HASH__';
const CACHE_NAME = `plex-request-${CACHE_VERSION}`;
// Base path ('' at the domain root, '/plex' under a sub-path), taken from the
// scope the page registered this worker with, so one sw.js works under any
// base path without a build step.
const BASE_PATH = new URL(self.registration.scope).pathname.replace(/\/+$/, '');
const DEFAULT_NOTIFICATION_URL = `${BASE_PATH}/`;
// Stored notification URLs written before the base path was configurable
// carry a literal /plex prefix; read them as base-relative.
const LEGACY_BASE_PATH = '/plex';

const stripPrefixSegment = (value, prefix) => {
  if (!prefix || !value.startsWith(prefix)) return null;
  const nextChar = value.charAt(prefix.length);
  if (nextChar && nextChar !== '/' && nextChar !== '?' && nextChar !== '#') return null;
  return value.slice(prefix.length);
};

// Mirrors toAppUrl() in src/shared/utils/basePath.ts.
const normalizeNotificationUrl = (url) => {
  if (typeof url !== 'string') {
    return DEFAULT_NOTIFICATION_URL;
  }

  const trimmed = url.trim();
  if (!trimmed) {
    return DEFAULT_NOTIFICATION_URL;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const rooted = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const rest =
    stripPrefixSegment(rooted, BASE_PATH) ??
    stripPrefixSegment(rooted, LEGACY_BASE_PATH) ??
    rooted;
  return `${BASE_PATH}/${rest.replace(/^\/+/, '')}`;
};

// Files that should always be fetched from network (never cached)
const NETWORK_ONLY_FILES = [
  `${BASE_PATH}/version.json`,
  `${BASE_PATH}/sw.js`,
  `${BASE_PATH}/index.html`,
  `${BASE_PATH}/`
];

// Install event - set up caches
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll([
        `${BASE_PATH}/`,
        `${BASE_PATH}/manifest.json`
      ]);
    })
  );
  self.skipWaiting();
});

// Activate event - clean up old caches
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Message event - allow page to communicate with service worker
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    // Force the waiting service worker to become active
    self.skipWaiting();
  }

  if (event.data && event.data.type === 'GET_VERSION') {
    // Send back the current cache version
    event.ports[0].postMessage({
      type: 'VERSION',
      version: CACHE_VERSION
    });
  }
});

// Push event - handle push notifications
self.addEventListener('push', event => {
  
  let data = {};
  
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'Plex Request', body: event.data.text() };
    }
  }

  const normalizedUrl = normalizeNotificationUrl(data.url);
  const options = {
    title: data.title || 'Plex Request Notification',
    body: data.body || 'You have a new notification',
    icon: `${BASE_PATH}/static/images/icons/plexdrop-play-icon.png`,
    badge: `${BASE_PATH}/static/images/icons/plexdrop-play-icon.png`,
    tag: data.tag || 'plex-request',
    data: {
      url: normalizedUrl,
      requestId: data.requestId,
      type: data.type
    },
    actions: [
      {
        action: 'view',
        title: '👀 View',
        icon: `${BASE_PATH}/images/icon-view.png`
      },
      {
        action: 'dismiss',
        title: '✕ Dismiss',
        icon: `${BASE_PATH}/images/icon-dismiss.png`
      }
    ],
    requireInteraction: data.requireInteraction || false,
    vibrate: data.vibrate || [200, 100, 200],
    silent: data.silent || false
  };

  event.waitUntil(
    self.registration.showNotification(options.title, options)
  );
});

// Notification click event - handle user interaction
self.addEventListener('notificationclick', event => {
  
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  // Default action or 'view' action
  const urlToOpen = normalizeNotificationUrl(event.notification.data?.url);
  
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      // Check if there's already a window/tab open with our app
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client.url.includes(BASE_PATH) && 'focus' in client) {
          // If we have a window open, focus it and navigate to the notification URL
          client.focus();
          if (client.navigate && urlToOpen !== client.url) {
            return client.navigate(urlToOpen);
          }
          return client;
        }
      }
      
      // If no window is open, open a new one
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});

// Notification close event - track dismissals
self.addEventListener('notificationclose', event => {
  
  // Optional: Send analytics or tracking data about notification dismissal
  const notificationData = event.notification.data;
  if (notificationData && notificationData.type) {
    // You could send fetch request to track dismissal
    // fetch('/api/notifications/dismissed', { method: 'POST', body: JSON.stringify(notificationData) });
  }
});

// Background sync for offline actions (future enhancement)
self.addEventListener('sync', event => {
  
  if (event.tag === 'background-sync') {
    event.waitUntil(
      // Handle background sync tasks
      Promise.resolve()
    );
  }
});

// Fetch event - network-first for critical files, cache-first for assets
self.addEventListener('fetch', event => {
  // Only handle requests to our app
  if (!event.request.url.includes(BASE_PATH)) {
    return;
  }

  // Marketing page is a separate static site - let nginx handle it directly.
  // (Avoids stale-cache issues when the page is edited.) Match the trailing
  // slash explicitly so future SPA paths like /plex/apps aren't bypassed.
  const swPathname = new URL(event.request.url).pathname;
  if (swPathname === `${BASE_PATH}/app` || swPathname.startsWith(`${BASE_PATH}/app/`)) {
    return;
  }

  const url = new URL(event.request.url);
  const pathname = url.pathname;

  // Check if this is a network-only file
  const isNetworkOnly = NETWORK_ONLY_FILES.some(file => pathname.endsWith(file) || pathname === file);

  if (isNetworkOnly) {
    // Network-first strategy for critical files
    event.respondWith(
      fetch(event.request)
        .then(response => {
          // Don't cache partial responses (206), API responses, or failed responses
          if (response &&
              response.status === 200 &&
              response.type === 'basic' &&
              !event.request.url.includes('/api/')) {
            // Clone the response before using it
            const responseToCache = response.clone();

            // Update cache with fresh content
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, responseToCache);
            });
          }

          return response;
        })
        .catch(() => {
          // Fall back to cache if network fails (offline support)
          return caches.match(event.request);
        })
    );
  } else {
    // Cache-first strategy for other assets (CSS, JS, images)
    event.respondWith(
      caches.match(event.request).then(response => {
        // Return cached version if available
        if (response) {
          return response;
        }

        // Fetch from network
        return fetch(event.request).then(networkResponse => {
          // Don't cache partial responses (206), API responses, or failed responses
          if (networkResponse &&
              networkResponse.status === 200 &&
              networkResponse.type === 'basic' &&
              !event.request.url.includes('/api/')) {
            // Cache new assets for offline support
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, responseToCache);
            });
          }

          return networkResponse;
        });
      })
    );
  }
});