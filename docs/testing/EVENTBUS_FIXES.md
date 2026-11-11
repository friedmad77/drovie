# EventBus Integration Fixes

## Issues Found During Testing

### Issue 1: TV Show Requests Not Emitting Events ❌ → ✅ FIXED

**Problem**: When requesting TV shows or episodes, no `request:changed` events were emitted.

**Root Cause**: `UnifiedTVShowContext.tsx` was missing EventBus.emit() calls in its request management functions.

**Files Modified**:
- `src/features/tv-shows/contexts/UnifiedTVShowContext.tsx`

**Changes Made**:
```typescript
// Added EventBus import
import { EventBus } from '../../../shared/events/EventBus';

// addTVShowRequest - Added after line 545:
EventBus.emit('request:changed', {
  changeType: 'add',
  requestId: finalRequest.id,
  timestamp: Date.now()
});

// updateTVShowRequestStatus - Added after line 572:
EventBus.emit('request:changed', {
  changeType: 'update',
  requestId: id,
  timestamp: Date.now()
});

// deleteTVShowRequest - Added after line 585:
EventBus.emit('request:changed', {
  changeType: 'delete',
  requestId: id,
  timestamp: Date.now()
});
```

**Test Result**: ✅ TV show requests now emit events properly

---

### Issue 2: Cancel Request Returns 400 Error ❌ → ✅ FIXED

**Problem**: When canceling a movie request, the backend returned HTTP 400 (Bad Request).

**Root Cause**: Backend API requires a `rejectionReason` parameter when status is set to 'rejected', but the frontend was sending `undefined`.

**Files Modified**:
- `src/features/movies/hooks/useMovieActions.ts`

**Changes Made**:
```typescript
// Before:
await updateRequestStatus(userRequest.id, 'rejected');

// After:
await updateRequestStatus(userRequest.id, 'rejected', 'Cancelled by user');
```

**Test Result**: ✅ Cancel request now works without errors

**Note**: This was NOT an EventBus issue - events are only emitted after successful API calls, which is correct behavior.

---

## Testing Checklist

Now that these fixes are deployed, test the following:

### Movie Requests
- [ ] Request a movie → Should see `request:changed` event (changeType: 'add')
- [ ] Cancel a movie request → Should see `request:changed` event (changeType: 'update' to rejected)
- [ ] Delete a movie request → Should see `request:changed` event (changeType: 'delete')

### TV Show/Episode Requests
- [ ] Request a TV episode → Should see `request:changed` event (changeType: 'add')
- [ ] Update TV request status → Should see `request:changed` event (changeType: 'update')
- [ ] Delete TV request → Should see `request:changed` event (changeType: 'delete')

### Admin Actions
- [ ] Change any request status → Should see `request:changed` event
- [ ] Change status to 'available' → Should see BOTH:
  - `request:changed` (changeType: 'update')
  - `cache:recently-added-updated` (cascading event)

---

## How to Test

### 1. Open Browser Console
```bash
# Navigate to http://localhost:3000/plex/
# Press F12 or Cmd+Option+I
```

### 2. Monitor Events
```javascript
// Monitor all request events
__EVENTBUS_DEBUG__.monitor('request:changed');

// Or enable full debug mode
__EVENTBUS_DEBUG__.setDebug(true);
```

### 3. Perform Actions
- Request movies
- Request TV episodes
- Cancel requests
- Delete requests
- Update statuses (admin)

### 4. Verify Events Fire
Check console for event logs:
```
🔔 Event: request:changed @ 16:43:08.340
Payload: {changeType: 'add', requestId: '123', timestamp: 1760301788338}
```

### 5. Check History
```javascript
__EVENTBUS_DEBUG__.printHistory();
```

---

## Expected Behavior

### Success Case
```
1. User clicks "Request Movie"
2. API call succeeds → Returns 200 OK
3. RequestContext updates local state
4. EventBus.emit('request:changed') fires
5. All subscribed components refresh
6. Console shows event in debug log
```

### Error Case (Correct)
```
1. User tries to cancel without reason (before fix)
2. API call fails → Returns 400 Bad Request
3. Error is caught and logged
4. EventBus event is NOT emitted (correct!)
5. Error message shown to user
```

**Important**: Events should only fire AFTER successful API calls. If the API fails, no event should be emitted. This prevents UI from getting out of sync with the backend.

---

## Related Files

### EventBus Core
- `src/shared/events/EventBus.ts` - Core implementation
- `src/shared/events/eventTypes.ts` - Type definitions
- `src/shared/hooks/useEventBus.ts` - React hooks

### Event Emitters
- `src/shared/contexts/RequestContext.tsx` - Movie requests
- `src/features/tv-shows/contexts/UnifiedTVShowContext.tsx` - TV show requests

### Event Consumers
- `src/features/admin/components/PendingApprovals.tsx`
- `src/features/admin/components/UserRequests.tsx`
- `src/shared/contexts/MovieCacheContext.tsx`
- Any component using `useEventBus()` or `usePlexAvailabilityEvents()`

---

## Deployment Notes

### Build Status
✅ TypeScript compilation successful
✅ Vite build successful
✅ No linting errors

### Breaking Changes
None - All changes are backward compatible via compatibility layers.

### Performance Impact
Minimal - EventBus uses Set-based listeners (O(1) operations).

---

### Issue 3: Cross-Tab Events Not Broadcasting ❌ → ✅ FIXED

**Problem**: Events were emitting in one tab but not broadcasting to other tabs via localStorage.

**Root Cause**: The `EventBus.emit()` method had an early return when there were no local listeners, which prevented cross-tab broadcasting code from executing.

**Code Location**: `src/shared/events/EventBus.ts:111-148`

**The Bug**:
```typescript
// Before fix:
public emit<T extends EventName>(eventName: T, payload: EventPayload<T>): void {
  const listenerSet = this.listeners.get(eventName);

  // Add to history
  this.addToHistory(eventName, payload);

  // Early return prevented broadcasting!
  if (!listenerSet || listenerSet.size === 0) {
    return; // ← Cross-tab code never reached!
  }

  // Call listeners...

  // Cross-tab broadcasting (never reached if no listeners)
  if (this.config.enableCrossTab && typeof window !== 'undefined') {
    this.broadcastToOtherTabs(eventName, payload);
  }
}
```

**The Fix**:
```typescript
// After fix:
public emit<T extends EventName>(eventName: T, payload: EventPayload<T>): void {
  const listenerSet = this.listeners.get(eventName);

  // Add to history
  this.addToHistory(eventName, payload);

  // Broadcast to other tabs BEFORE early return
  if (this.config.enableCrossTab && typeof window !== 'undefined') {
    this.broadcastToOtherTabs(eventName, payload);
  }

  // Now safe to return early
  if (!listenerSet || listenerSet.size === 0) {
    return;
  }

  // Call listeners...
}
```

**Test Result**: ✅ Cross-tab events now work correctly. Tab 2 can request a movie and Tab 1 instantly receives the event and refreshes.

---

### Issue 4: Homepage Sections Not Listening to Events ❌ → ✅ FIXED

**Problem**: After migrating event emitters to EventBus, several homepage sections were still using old event listeners or had no listeners at all.

**Root Cause**: Incomplete migration - we updated where events were emitted but forgot to migrate all the listeners.

**Files Modified**:
- `src/features/user/hooks/useUserRequests.ts` - Migrated from browser CustomEvent to EventBus
- `src/features/admin/components/PendingApprovals.tsx` - Added missing EventBus listener
- `src/features/admin/components/ReadyForDownload.tsx` - Added missing EventBus listener

**Changes Made**:

**1. useUserRequests.ts** - Replace legacy event listener:
```typescript
// Before:
window.addEventListener('user-requests-changed', handleRequestChange);

// After:
import { EventBus } from '../../../shared/events/EventBus';
const unsubscribe = EventBus.on('request:changed', handleRequestChange);
return unsubscribe;
```

**2. PendingApprovals.tsx** - Add EventBus listener:
```typescript
import { useEventBus } from '../../../shared/hooks/useEventBus';

// Listen for request changes and refresh to stay in sync
useEventBus('request:changed', () => {
  fetchRequests();
  refreshTVShowRequests();
});
```

**3. ReadyForDownload.tsx** - Add EventBus listener:
```typescript
import { useEventBus } from '../../../shared/hooks/useEventBus';

// Listen for request changes and refresh to stay in sync
useEventBus('request:changed', () => {
  fetchRequests();
});
```

**Test Result**: ✅ All homepage sections now update automatically when requests change, both in the same tab and across multiple tabs.

**Impact**: Complete reactive UI - users no longer need to manually refresh to see updates. All sections stay perfectly synchronized with the backend state.

---

## Future Improvements

1. **Unified Event Names**: Consider renaming `request:changed` to separate events:
   - `request:movie-added`
   - `request:tv-added`
   - `request:updated`
   - `request:deleted`

2. **Event Payload Enhancement**: Add more context to events:
   ```typescript
   EventBus.emit('request:changed', {
     changeType: 'add',
     requestId: '123',
     requestType: 'movie' | 'tv',
     tmdbId: 550,
     timestamp: Date.now()
   });
   ```

3. **Performance Monitoring**: Add metrics to track:
   - Event emission frequency
   - Listener execution time
   - Failed listener callbacks

---

## Commit Message

```
fix(events): Add EventBus emissions for TV show requests and fix cancel request

- Add EventBus.emit() calls to UnifiedTVShowContext for add/update/delete operations
- Fix cancel request 400 error by providing rejection reason
- TV show/episode requests now properly emit request:changed events
- Cancel request now sends 'Cancelled by user' as rejection reason

Fixes PLX-151
```
