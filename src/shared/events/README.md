# Unified EventBus System

## Overview

The EventBus provides a centralized, type-safe event system for cross-component communication throughout the Plex Request application. It consolidates four previously separate event patterns into a single, consistent API.

## Architecture

### Core Components

1. **EventBus** (`EventBus.ts`) - Singleton event manager with:
   - Type-safe event subscriptions
   - Automatic cleanup with unsubscribe functions
   - Error handling and logging
   - Event history for debugging
   - Cross-tab communication via localStorage

2. **Event Types** (`eventTypes.ts`) - Central type definitions:
   - `EventMap` - Master type map for all events
   - `EventName` - Type-safe event name literals
   - `EventPayload<T>` - Type-safe payload extraction

3. **React Hooks** (`useEventBus.ts`) - React integration:
   - `useEventBus(event, callback, enabled)` - Subscribe to events
   - `useEventBusOnce(event, callback, enabled)` - One-time subscription
   - `useEventBusEmit()` - Get stable emit function

4. **Debug Tools** (`eventDebug.ts`) - Development utilities (see below)

## Event Types

### Plex Availability Events
```typescript
EventBus.emit('plex:availability-changed', {
  transitionedToAvailable: 5,
  totalChecked: 20,
  timestamp: new Date(),
  checkType: 'scheduled'
});
```

**Use Case**: Notifies components when movies transition to "available" status after background checker runs.

### Cache Busting Events
```typescript
EventBus.emit('cache:recently-added-updated', {
  timestamp: Date.now(),
  payload: {
    newMovieCount: 3,
    affectedRequestIds: [123, 456, 789]
  }
});
```

**Use Case**: Invalidates cached data when recently added Plex content changes. Supports cross-tab synchronization.

### Section Configuration Events
```typescript
EventBus.emit('section:config-refresh', {
  timestamp: Date.now(),
  payload: {
    sectionId: 'featured-movies',
    action: 'reorder'
  }
});
```

**Use Case**: Notifies components when admin changes homepage section settings (enable/disable/reorder).

### User Request Events
```typescript
EventBus.emit('request:changed', {
  changeType: 'add' | 'update' | 'delete',
  requestId: '123',
  timestamp: Date.now()
});

EventBus.emit('request:movie-availability-update', {
  movieId: 550,
  isAvailable: true,
  timestamp: Date.now()
});
```

**Use Case**: Notifies components when requests are added, updated, or deleted. Refreshes request lists across the app.

## Usage Examples

### Basic Subscription (React Hook)
```typescript
import { useEventBus } from '@/shared/hooks/useEventBus';

function MyComponent() {
  useEventBus('plex:availability-changed', (detail) => {
    console.log(`${detail.transitionedToAvailable} movies became available`);
    refetchData();
  });

  return <div>...</div>;
}
```

### Conditional Subscription
```typescript
function AdminPanel() {
  const { user } = useAuth();

  // Only subscribe if user is admin
  useEventBus('request:changed', handleRequestChange, user?.isAdmin);
}
```

### One-Time Subscription
```typescript
import { useEventBusOnce } from '@/shared/hooks/useEventBus';

function WelcomeModal() {
  useEventBusOnce('cache:recently-added-updated', () => {
    console.log('First cache update detected, closing modal...');
    setModalOpen(false);
  });
}
```

### Emitting Events
```typescript
import { useEventBusEmit } from '@/shared/hooks/useEventBus';

function SettingsForm() {
  const emit = useEventBusEmit();

  const handleSave = async () => {
    await saveSettings();

    // Notify all components about the change
    emit('section:config-refresh', {
      timestamp: Date.now(),
      payload: { action: 'reorder' }
    });
  };
}
```

### Direct EventBus Usage (Non-React)
```typescript
import { EventBus } from '@/shared/events/EventBus';

// Subscribe
const unsubscribe = EventBus.on('request:changed', (event) => {
  console.log('Request changed:', event);
});

// Emit
EventBus.emit('request:changed', {
  changeType: 'add',
  requestId: '123',
  timestamp: Date.now()
});

// Cleanup
unsubscribe();
```

## Debugging

### Browser Console Tools

In development mode, EventBus exposes debugging tools via `window.__EVENTBUS_DEBUG__`:

```javascript
// Enable debug logging
__EVENTBUS_DEBUG__.setDebug(true);

// View event history
__EVENTBUS_DEBUG__.printHistory();

// Monitor specific event
const stop = __EVENTBUS_DEBUG__.monitor('plex:availability-changed');
// ... wait for events ...
stop(); // Stop monitoring

// Get info about all events
__EVENTBUS_DEBUG__.getInfo();

// Get listener count
__EVENTBUS_DEBUG__.listenerCount('request:changed'); // => 3

// Clear history
__EVENTBUS_DEBUG__.clearHistory();
```

### Logging

EventBus automatically logs all events when debug mode is enabled:

```
[EventBus] Emitting 'plex:availability-changed' to 2 listeners { transitionedToAvailable: 5, ... }
[EventBus] Subscribed to 'request:changed' (3 listeners)
```

## Migration Guide

### Legacy Code Patterns

The EventBus maintains backward compatibility with legacy event patterns:

#### Old: Plex Availability Events
```typescript
// Still works, but deprecated
import { usePlexAvailabilityEvents } from '@/shared/hooks/usePlexAvailabilityEvents';

usePlexAvailabilityEvents((detail) => {
  console.log(detail.transitionedToAvailable);
});
```

#### New: Unified EventBus
```typescript
import { useEventBus } from '@/shared/hooks/useEventBus';

useEventBus('plex:availability-changed', (detail) => {
  console.log(detail.transitionedToAvailable);
});
```

### Migrating Components

1. **Replace legacy imports**:
   ```typescript
   // Old
   import { onPlexAvailabilityChanged } from '@/shared/events/plexAvailabilityEvents';

   // New
   import { useEventBus } from '@/shared/hooks/useEventBus';
   ```

2. **Update subscriptions**:
   ```typescript
   // Old
   useEffect(() => {
     const cleanup = onPlexAvailabilityChanged(callback);
     return cleanup;
   }, []);

   // New
   useEventBus('plex:availability-changed', callback);
   ```

3. **Update emissions**:
   ```typescript
   // Old
   window.dispatchEvent(new CustomEvent('user-requests-changed'));

   // New
   EventBus.emit('request:changed', {
     changeType: 'add',
     timestamp: Date.now()
   });
   ```

## Benefits

### Type Safety
- Full TypeScript autocomplete for event names
- Type-safe payload structures
- Compile-time error checking

### Consistency
- Single API for all events
- Consistent patterns across codebase
- Easier to learn and maintain

### Debugging
- Centralized event history
- Browser console tools
- Built-in logging and monitoring

### Performance
- Set-based listeners (O(1) add/remove)
- Automatic cleanup on unmount
- Optional cross-tab communication

### Maintainability
- Single source of truth for events
- Easy to add new event types
- Clear documentation and examples

## Best Practices

1. **Always use type-safe event names** - Let TypeScript guide you
2. **Include timestamps** - Helps with debugging and history
3. **Use hooks in React** - Automatic cleanup and stable callbacks
4. **Enable debug mode during development** - Catch issues early
5. **Document new event types** - Update `eventTypes.ts` and this README

## Future Enhancements

- [ ] React DevTools integration
- [ ] Performance monitoring and metrics
- [ ] Event replay for testing
- [ ] EventBus middleware support
- [ ] Async event handlers with promises

## Related Files

- `src/shared/events/EventBus.ts` - Core implementation
- `src/shared/events/eventTypes.ts` - Type definitions
- `src/shared/hooks/useEventBus.ts` - React hooks
- `src/shared/events/eventDebug.ts` - Debug utilities
- `src/shared/hooks/usePlexAvailabilityEvents.ts` - Legacy compatibility layer
- `src/shared/utils/cacheBusting.ts` - Legacy compatibility layer
- `src/features/settings/hooks/useSectionConfigRefresh.ts` - Legacy compatibility layer
